/**
 * Real-Time Mesh Replica Sync Client (WebSocket + HTTP Snapshot + BroadcastChannel)
 * Keeps every device connected to the internet acting as an equal cloud replica,
 * synchronizing all registrations, attendance, offers, holds, and events in real time.
 */

import type { ReplicaSnapshot, UserRole } from '../types.ts';
import { getApiBaseUrl } from '../utils/apiBase.ts';
import { fetchWithAuth, getStoredAuthToken } from './auth.ts';
import {
  getOrCreateDeviceNodeId,
  getPendingReplicaEvents,
  initBroadcastBus,
  loadReplicaSnapshot,
  markReplicaEventsSynced,
  mergeIncomingIntoLocalReplica,
  saveReplicaSnapshot,
} from './replicaEngine.ts';
import { getStoredRetentionHolds, getStoredSiteOffers, saveStoredRetentionHolds, saveStoredSiteOffers } from './enterpriseCompliance.ts';
import {
  drainOfflineSyncQueue,
  getStoredLabourers,
  getStoredLogs,
  saveStoredLogs,
  syncOfflineRegistrations,
} from './storage.ts';
import { syncWalDeltaBatch } from './offlineWal.ts';

export interface MeshConnectionState {
  wsConnected: boolean;
  connectedPeers: number;
  nodeId: string;
  totalEvents: number;
  pendingEvents: number;
  lastConvergedAt?: string;
}

type MeshListener = (state: MeshConnectionState, snapshot?: ReplicaSnapshot) => void;

const meshListeners = new Set<MeshListener>();
let activeWs: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let currentState: MeshConnectionState = {
  wsConnected: false,
  connectedPeers: 1,
  nodeId: getOrCreateDeviceNodeId(),
  totalEvents: 0,
  pendingEvents: 0,
};

function notifyMeshListeners(snapshot?: ReplicaSnapshot) {
  meshListeners.forEach((cb) => {
    try {
      cb(currentState, snapshot);
    } catch {}
  });
}

function getWebSocketUrl(): string {
  const base = getApiBaseUrl();
  if (base) {
    const u = new URL(base);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = '/ws/replica';
    return u.toString();
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/replica`;
  }
  return 'ws://localhost:3000/ws/replica';
}

function syncProjectionsToLegacyStores(snap: ReplicaSnapshot) {
  try {
    if (Array.isArray(snap.logs) && snap.logs.length > 0) {
      saveStoredLogs(snap.logs);
    }
    if (Array.isArray(snap.workers) && snap.workers.length > 0 && typeof localStorage !== 'undefined') {
      localStorage.setItem('shramik_sakshi_registered_labourers_v1', JSON.stringify(snap.workers));
    }
    if (Array.isArray(snap.offers) && snap.offers.length > 0) {
      saveStoredSiteOffers(snap.offers);
    }
    if (Array.isArray(snap.holds)) {
      saveStoredRetentionHolds(snap.holds);
    }
  } catch {}
}

export function subscribeToMeshState(listener: MeshListener): () => void {
  meshListeners.add(listener);
  loadReplicaSnapshot().then((snap) => {
    currentState = {
      ...currentState,
      nodeId: snap.nodeId,
      totalEvents: snap.events.length,
      pendingEvents: snap.events.filter((e) => !e.syncedToMesh).length,
      connectedPeers: snap.connectedPeers ?? currentState.connectedPeers,
      lastConvergedAt: snap.lastConvergedAt,
    };
    listener(currentState, snap);
  });
  return () => {
    meshListeners.delete(listener);
  };
}

/**
 * Performs a full bidirectional convergence between this device's IndexedDB replica
 * and the real-time mesh relay (pushing offline registrations/WALs/events and pulling all peer state).
 */
export async function convergeWithMesh(userRole: UserRole = 'worker'): Promise<ReplicaSnapshot | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  try {
    // 1. Drain offline registration queue, WAL deltas, and legacy queue first
    await syncOfflineRegistrations().catch(() => ({ syncedCount: 0 }));
    await syncWalDeltaBatch().catch(() => ({ synced: 0, failed: 0 }));
    await drainOfflineSyncQueue(userRole).catch(() => ({ syncedCount: 0 }));

    // 2. Gather local full-replica state to converge
    const localSnap = await loadReplicaSnapshot();
    const pendingEvents = await getPendingReplicaEvents();

    const payload = {
      nodeId: localSnap.nodeId,
      lamportClock: localSnap.lamportClock,
      role: userRole,
      events: pendingEvents,
      workers: localSnap.workers.length > 0 ? localSnap.workers : getStoredLabourers(),
      logs: localSnap.logs.length > 0 ? localSnap.logs : getStoredLogs(),
      offers: localSnap.offers.length > 0 ? localSnap.offers : getStoredSiteOffers(),
      holds: localSnap.holds.length > 0 ? localSnap.holds : getStoredRetentionHolds(),
      disputes: localSnap.disputes || [],
    };

    const res = await fetchWithAuth('/api/replica/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    if (data?.snapshot) {
      if (pendingEvents.length > 0) {
        await markReplicaEventsSynced(pendingEvents.map((e) => e.eventId));
      }
      const { merged } = await mergeIncomingIntoLocalReplica(data.snapshot, true);
      syncProjectionsToLegacyStores(merged);
      currentState = {
        ...currentState,
        connectedPeers: data.snapshot.connectedPeers ?? currentState.connectedPeers,
        totalEvents: merged.events.length,
        pendingEvents: merged.events.filter((e) => !e.syncedToMesh).length,
        lastConvergedAt: merged.lastConvergedAt,
      };
      notifyMeshListeners(merged);
      return merged;
    }
  } catch (err) {
    console.warn('[MeshSync] Convergence note:', (err as Error).message);
  }
  return null;
}

export function startMeshRealtimeSync(
  userRole: UserRole = 'worker',
  onConvergedSnapshot?: (snap: ReplicaSnapshot) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let disposed = false;

  // Seed initial local snapshot from existing stores if empty
  loadReplicaSnapshot().then(async (snap) => {
    if (snap.logs.length === 0 || snap.workers.length === 0) {
      const seeded: ReplicaSnapshot = {
        ...snap,
        workers: snap.workers.length > 0 ? snap.workers : getStoredLabourers(),
        logs: snap.logs.length > 0 ? snap.logs : getStoredLogs(),
        offers: snap.offers.length > 0 ? snap.offers : getStoredSiteOffers(),
        holds: snap.holds.length > 0 ? snap.holds : getStoredRetentionHolds(),
      };
      await saveReplicaSnapshot(seeded);
    }
  });

  // Listen to same-device BroadcastChannel tabs
  const stopBroadcast = initBroadcastBus(async (incoming) => {
    const { merged } = await mergeIncomingIntoLocalReplica(incoming, false);
    syncProjectionsToLegacyStores(merged);
    currentState = {
      ...currentState,
      totalEvents: merged.events.length,
      pendingEvents: merged.events.filter((e) => !e.syncedToMesh).length,
      lastConvergedAt: merged.lastConvergedAt,
    };
    notifyMeshListeners(merged);
    onConvergedSnapshot?.(merged);
  });

  const connectWs = () => {
    if (disposed || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    if (activeWs && (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const ws = new WebSocket(getWebSocketUrl());
      activeWs = ws;

      ws.onopen = async () => {
        if (disposed) {
          ws.close();
          return;
        }
        const snap = await loadReplicaSnapshot();
        currentState = { ...currentState, wsConnected: true };
        notifyMeshListeners();

        ws.send(
          JSON.stringify({
            type: 'HELLO',
            nodeId: snap.nodeId,
            role: userRole,
            eventCount: snap.events.length,
            token: getStoredAuthToken() || undefined,
          })
        );

        const converged = await convergeWithMesh(userRole);
        if (converged) onConvergedSnapshot?.(converged);
      };

      ws.onmessage = async (msgEv) => {
        try {
          const msg = JSON.parse(String(msgEv.data || '{}'));
          if (msg.type === 'PEER_LIST') {
            const current = await loadReplicaSnapshot();
            const updated: ReplicaSnapshot = {
              ...current,
              connectedPeers: msg.connectedPeers ?? current.connectedPeers,
              peerNodes: msg.peerNodes ?? current.peerNodes,
            };
            await saveReplicaSnapshot(updated);
            currentState = {
              ...currentState,
              connectedPeers: msg.connectedPeers ?? currentState.connectedPeers,
            };
            notifyMeshListeners(updated);
            return;
          }

          if (msg.type === 'REPLICA_UPDATE' && msg.snapshot) {
            if (msg.originNodeId === getOrCreateDeviceNodeId() && !msg.forceApply) {
              return;
            }
            const { merged } = await mergeIncomingIntoLocalReplica(msg.snapshot, true);
            syncProjectionsToLegacyStores(merged);
            currentState = {
              ...currentState,
              connectedPeers: msg.snapshot.connectedPeers ?? currentState.connectedPeers,
              totalEvents: merged.events.length,
              pendingEvents: merged.events.filter((e) => !e.syncedToMesh).length,
              lastConvergedAt: merged.lastConvergedAt,
            };
            notifyMeshListeners(merged);
            onConvergedSnapshot?.(merged);
          }
        } catch {}
      };

      ws.onclose = () => {
        if (activeWs === ws) activeWs = null;
        currentState = { ...currentState, wsConnected: false };
        notifyMeshListeners();
        if (!disposed) {
          reconnectTimer = setTimeout(connectWs, 3000);
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {}
      };
    } catch {
      if (!disposed) {
        reconnectTimer = setTimeout(connectWs, 4000);
      }
    }
  };

  const handleOnline = async () => {
    connectWs();
    const converged = await convergeWithMesh(userRole);
    if (converged) onConvergedSnapshot?.(converged);
  };

  const handleOffline = () => {
    currentState = { ...currentState, wsConnected: false };
    notifyMeshListeners();
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  if (navigator.onLine) {
    connectWs();
    convergeWithMesh(userRole).then((converged) => {
      if (converged && !disposed) onConvergedSnapshot?.(converged);
    });
  }

  heartbeatTimer = setInterval(() => {
    if (navigator.onLine) {
      if (!activeWs || activeWs.readyState !== WebSocket.OPEN) {
        connectWs();
      } else {
        try {
          activeWs.send(JSON.stringify({ type: 'PING', nodeId: getOrCreateDeviceNodeId(), role: userRole }));
        } catch {}
      }
    }
  }, 20000);

  return () => {
    disposed = true;
    stopBroadcast();
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (activeWs) {
      try {
        activeWs.close();
      } catch {}
      activeWs = null;
    }
  };
}
