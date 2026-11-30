/**
 * Server-side Canonical Replica Event Log & Peer Convergence Store
 * Keeps the server's file/Postgres state converged with all connected devices/apps
 * and exposes atomic event append + deterministic merge.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { PeerNodeInfo, ReplicaEvent, ReplicaEventType, UserRole } from '../types.ts';
import { mergeReplicaEvents } from './replicaMerge.ts';

const REPLICA_EVENTS_FILE = path.resolve('replica_events_db.json');

let cachedEvents: ReplicaEvent[] | null = null;
const activePeers = new Map<string, PeerNodeInfo>();

export function readReplicaEventsFile(): ReplicaEvent[] {
  if (cachedEvents) return cachedEvents;
  try {
    if (fs.existsSync(REPLICA_EVENTS_FILE)) {
      const raw = fs.readFileSync(REPLICA_EVENTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cachedEvents = parsed;
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[ReplicaStore] Failed reading replica_events_db.json:', err);
  }
  cachedEvents = [];
  return cachedEvents;
}

export function writeReplicaEventsFile(events: ReplicaEvent[]): void {
  cachedEvents = events.slice(0, 1500);
  try {
    const tmp = `${REPLICA_EVENTS_FILE}.tmp.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(cachedEvents, null, 2), 'utf-8');
    fs.renameSync(tmp, REPLICA_EVENTS_FILE);
  } catch (err) {
    console.warn('[ReplicaStore] Failed writing replica_events_db.json:', err);
  }
}

export function appendServerReplicaEvent(
  type: ReplicaEventType,
  payload: any,
  actorPhone: string | undefined,
  actorRole: UserRole,
  originNodeId: string = 'RELAY-NODE'
): ReplicaEvent {
  const current = readReplicaEventsFile();
  const maxClock = current.reduce((m, e) => Math.max(m, e.lamportClock || 0), 1);
  const lamportClock = maxClock + 1;
  const hlcTimestamp = new Date().toISOString();
  const eventId = `ev_${Date.now()}_${lamportClock}_${crypto.randomBytes(3).toString('hex')}`;
  const eventHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ eventId, type, originNodeId, hlcTimestamp, lamportClock, actorPhone, actorRole, payload }))
    .digest('hex');

  const event: ReplicaEvent = {
    eventId,
    type,
    originNodeId,
    hlcTimestamp,
    lamportClock,
    actorPhone,
    actorRole,
    payload,
    eventHash,
    syncedToMesh: true,
  };

  const { merged } = mergeReplicaEvents(current, [event], true);
  writeReplicaEventsFile(merged);
  return event;
}

export function mergeServerReplicaEvents(incoming: ReplicaEvent[]): { merged: ReplicaEvent[]; newlyAdded: ReplicaEvent[] } {
  const current = readReplicaEventsFile();
  const existingIds = new Set(current.map((e) => e.eventId));
  const newlyAdded = incoming.filter((e) => e && e.eventId && !existingIds.has(e.eventId));
  const { merged } = mergeReplicaEvents(current, incoming, true);
  if (newlyAdded.length > 0) {
    writeReplicaEventsFile(merged);
  }
  return { merged, newlyAdded };
}

export function upsertPeerNode(info: PeerNodeInfo): PeerNodeInfo[] {
  activePeers.set(info.nodeId, info);
  return getPeerNodesList();
}

export function markPeerOffline(nodeId: string): PeerNodeInfo[] {
  const existing = activePeers.get(nodeId);
  if (existing) {
    activePeers.set(nodeId, { ...existing, online: false, lastSeenAt: new Date().toISOString() });
  }
  return getPeerNodesList();
}

export function getPeerNodesList(): PeerNodeInfo[] {
  const now = Date.now();
  return Array.from(activePeers.values())
    .filter((p) => p.online || now - new Date(p.lastSeenAt).getTime() < 24 * 60 * 60 * 1000)
    .sort((a, b) => Number(b.online) - Number(a.online));
}
