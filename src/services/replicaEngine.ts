/**
 * Browser & Mobile Full-Replica Node Engine (IndexedDB + BroadcastChannel)
 * Every installed device acts as an equal cloud replica holding the full true log
 * of everything that has happened across all apps and devices.
 */

import type {
  RegisteredLabour,
  ReplicaEvent,
  ReplicaEventType,
  ReplicaSnapshot,
  RetentionHoldRecord,
  SiteDeploymentOffer,
  UserRole,
  WorkLog,
} from '../types.ts';
import { computeSha256Hex } from './offlineAuth.ts';
import { mergeReplicaSnapshots } from './replicaMerge.ts';

const REPLICA_DB_NAME = 'ShramikSakshiReplicaDB_v3';
const REPLICA_STORE_NAME = 'canonical_snapshot';
const NODE_ID_KEY = 'shramik_sakshi_device_node_id_v1';
const REPLICA_BACKUP_KEY = 'shramik_sakshi_replica_snapshot_v1';
const BROADCAST_CHANNEL_NAME = 'shramik_sakshi_mesh_v1';

type SnapshotListener = (snapshot: ReplicaSnapshot) => void;

const listeners = new Set<SnapshotListener>();
let broadcastChannel: BroadcastChannel | null = null;
let inMemorySnapshot: ReplicaSnapshot | null = null;

export function getOrCreateDeviceNodeId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(NODE_ID_KEY);
      if (existing) return existing;
      const generated = `NODE-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
      localStorage.setItem(NODE_ID_KEY, generated);
      return generated;
    }
  } catch {}
  return `NODE-MEM-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function createEmptySnapshot(): ReplicaSnapshot {
  return {
    nodeId: getOrCreateDeviceNodeId(),
    lamportClock: 1,
    events: [],
    workers: [],
    logs: [],
    offers: [],
    holds: [],
    disputes: [],
    connectedPeers: 1,
    peerNodes: [],
    lastConvergedAt: new Date().toISOString(),
  };
}

function openReplicaDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB unavailable'));
    }
    const req = indexedDB.open(REPLICA_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(REPLICA_STORE_NAME)) {
        db.createObjectStore(REPLICA_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function notifyReplicaListeners(snapshot: ReplicaSnapshot): void {
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {}
  });
}

export function subscribeToReplicaSnapshot(listener: SnapshotListener): () => void {
  listeners.add(listener);
  if (inMemorySnapshot) {
    listener(inMemorySnapshot);
  } else {
    loadReplicaSnapshot().then((snap) => listener(snap));
  }
  return () => {
    listeners.delete(listener);
  };
}

export async function loadReplicaSnapshot(): Promise<ReplicaSnapshot> {
  if (inMemorySnapshot) return inMemorySnapshot;

  try {
    const db = await openReplicaDB();
    const record = await new Promise<{ key: string; snapshot: ReplicaSnapshot } | undefined>((resolve) => {
      const tx = db.transaction(REPLICA_STORE_NAME, 'readonly');
      const req = tx.objectStore(REPLICA_STORE_NAME).get('master');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    });
    if (record?.snapshot) {
      inMemorySnapshot = { ...record.snapshot, nodeId: getOrCreateDeviceNodeId() };
      return inMemorySnapshot;
    }
  } catch {}

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(REPLICA_BACKUP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ReplicaSnapshot;
        if (parsed && Array.isArray(parsed.events)) {
          inMemorySnapshot = { ...parsed, nodeId: getOrCreateDeviceNodeId() };
          return inMemorySnapshot;
        }
      }
    }
  } catch {}

  inMemorySnapshot = createEmptySnapshot();
  return inMemorySnapshot;
}

export async function saveReplicaSnapshot(snapshot: ReplicaSnapshot): Promise<void> {
  inMemorySnapshot = snapshot;

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REPLICA_BACKUP_KEY, JSON.stringify(snapshot));
    }
  } catch {}

  try {
    const db = await openReplicaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(REPLICA_STORE_NAME, 'readwrite');
      tx.objectStore(REPLICA_STORE_NAME).put({ key: 'master', snapshot });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}

  notifyReplicaListeners(snapshot);
}

export function initBroadcastBus(onIncoming: (snap: Partial<ReplicaSnapshot>) => void): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  }
  const handler = (ev: MessageEvent) => {
    const msg = ev.data;
    if (msg && msg.kind === 'REPLICA_UPDATE' && msg.originNodeId !== getOrCreateDeviceNodeId()) {
      onIncoming(msg.snapshot);
    }
  };
  broadcastChannel.addEventListener('message', handler);
  return () => {
    broadcastChannel?.removeEventListener('message', handler);
  };
}

export function postToBroadcastBus(snapshot: Partial<ReplicaSnapshot>): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    if (!broadcastChannel) {
      broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    }
    broadcastChannel.postMessage({
      kind: 'REPLICA_UPDATE',
      originNodeId: getOrCreateDeviceNodeId(),
      snapshot,
    });
  } catch {}
}

export async function recordLocalReplicaEvent(
  type: ReplicaEventType,
  payload: any,
  actorPhone: string | undefined,
  actorRole: UserRole,
  statePatch?: {
    workers?: RegisteredLabour[];
    logs?: WorkLog[];
    offers?: SiteDeploymentOffer[];
    holds?: RetentionHoldRecord[];
    disputes?: any[];
  }
): Promise<{ event: ReplicaEvent; snapshot: ReplicaSnapshot }> {
  const current = await loadReplicaSnapshot();
  const nextClock = (current.lamportClock || 1) + 1;
  const hlcTimestamp = new Date().toISOString();
  const nodeId = current.nodeId || getOrCreateDeviceNodeId();
  const eventId = `ev_${Date.now()}_${nextClock}_${Math.random().toString(36).slice(2, 7)}`;

  const digestSeed = JSON.stringify({ eventId, type, nodeId, hlcTimestamp, nextClock, actorPhone, actorRole, payload });
  const eventHash = await computeSha256Hex(digestSeed);

  const event: ReplicaEvent = {
    eventId,
    type,
    originNodeId: nodeId,
    hlcTimestamp,
    lamportClock: nextClock,
    actorPhone,
    actorRole,
    payload,
    eventHash,
    syncedToMesh: false,
  };

  const incomingPatch: Partial<ReplicaSnapshot> = {
    lamportClock: nextClock,
    events: [event],
    ...(statePatch || {}),
  };

  const { merged } = mergeReplicaSnapshots(current, incomingPatch, false);
  await saveReplicaSnapshot(merged);
  postToBroadcastBus({
    lamportClock: merged.lamportClock,
    events: [event],
    ...(statePatch || {}),
  });

  return { event, snapshot: merged };
}

export async function mergeIncomingIntoLocalReplica(
  incoming: Partial<ReplicaSnapshot>,
  markSynced: boolean = true
): Promise<{ merged: ReplicaSnapshot; newEventsCount: number }> {
  const current = await loadReplicaSnapshot();
  const { merged, newEventsCount } = mergeReplicaSnapshots(current, incoming, markSynced);
  await saveReplicaSnapshot(merged);
  return { merged, newEventsCount };
}

export async function getPendingReplicaEvents(): Promise<ReplicaEvent[]> {
  const snap = await loadReplicaSnapshot();
  return (snap.events || []).filter((e) => !e.syncedToMesh);
}

export async function markReplicaEventsSynced(eventIds: string[]): Promise<void> {
  if (!eventIds.length) return;
  const idSet = new Set(eventIds);
  const current = await loadReplicaSnapshot();
  const updated: ReplicaSnapshot = {
    ...current,
    events: current.events.map((e) => (idSet.has(e.eventId) ? { ...e, syncedToMesh: true } : e)),
    workers: current.workers.map((w) => ({ ...w, syncState: 'synced' })),
    lastConvergedAt: new Date().toISOString(),
  };
  await saveReplicaSnapshot(updated);
}

export async function exportReplicaBundleJson(): Promise<string> {
  const snap = await loadReplicaSnapshot();
  return JSON.stringify(
    {
      format: 'SHRAMIK_SAKSHI_PEER_REPLICA_V1',
      exportedAt: new Date().toISOString(),
      snapshot: snap,
    },
    null,
    2
  );
}

export async function importAndMergeReplicaBundle(rawJson: string): Promise<{ merged: ReplicaSnapshot; newEventsCount: number }> {
  const parsed = JSON.parse(rawJson);
  const incoming: Partial<ReplicaSnapshot> = parsed?.snapshot ? parsed.snapshot : parsed;
  if (!incoming || (!Array.isArray(incoming.events) && !Array.isArray(incoming.logs) && !Array.isArray(incoming.workers))) {
    throw new Error('Invalid peer replica bundle format.');
  }
  const result = await mergeIncomingIntoLocalReplica(incoming, false);
  postToBroadcastBus(result.merged);
  return result;
}
