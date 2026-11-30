/**
 * Shared Deterministic Full-Replica CRDT Merge Logic
 * Used identically on every client device/browser/APK AND server relay
 * so there is no single "central device" bottleneck and every online node converges
 * to the exact same canonical "true log of whatever has happened".
 */

import type {
  RegisteredLabour,
  ReplicaEvent,
  ReplicaSnapshot,
  RetentionHoldRecord,
  SiteDeploymentOffer,
  WorkLog,
} from '../types.ts';

const STATUS_PRIORITY: Record<string, number> = {
  pending: 1,
  location_submitted: 1,
  location_matched: 2,
  verified: 3,
  attendance_acknowledged: 4,
  disputed: 5,
  attendance_disputed: 5,
};

function statusScore(status?: string): number {
  return status ? STATUS_PRIORITY[status] || 0 : 0;
}

export function mergeWorkLogLists(local: WorkLog[], incoming: WorkLog[]): WorkLog[] {
  const byId = new Map<string, WorkLog>();

  const applyLog = (item: WorkLog) => {
    if (!item || !item.id) return;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, { ...item });
      return;
    }

    const prevScore = Math.max(statusScore(prev.verification_status), statusScore(prev.status));
    const nextScore = Math.max(statusScore(item.verification_status), statusScore(item.status));

    // Preserve check-out metadata and highest-authority verification state
    const checkOutTime =
      prev.check_out_time && item.check_out_time
        ? prev.check_out_time > item.check_out_time
          ? prev.check_out_time
          : item.check_out_time
        : item.check_out_time || prev.check_out_time;

    const merged: WorkLog = {
      ...prev,
      ...item,
      check_out_time: checkOutTime,
      hours_worked: item.check_out_time ? item.hours_worked : prev.check_out_time ? prev.hours_worked : item.hours_worked || prev.hours_worked,
      actual_wage_earned:
        item.check_out_time && item.actual_wage_earned
          ? item.actual_wage_earned
          : prev.check_out_time && prev.actual_wage_earned
          ? prev.actual_wage_earned
          : item.actual_wage_earned ?? prev.actual_wage_earned,
      shift_status: item.check_out_time ? item.shift_status : prev.check_out_time ? prev.shift_status : item.shift_status || prev.shift_status,
      verification_status: nextScore >= prevScore ? item.verification_status : prev.verification_status,
      status: nextScore >= prevScore ? item.status : prev.status,
      estoppel_active: Boolean(prev.estoppel_active || item.estoppel_active),
      amount_paid: Math.max(Number(prev.amount_paid) || 0, Number(item.amount_paid) || 0) || item.amount_paid || prev.amount_paid,
    };

    byId.set(item.id, merged);
  };

  local.forEach(applyLog);
  incoming.forEach(applyLog);

  return Array.from(byId.values()).sort((a, b) => {
    const ta = new Date(a.created_at || a.date || 0).getTime();
    const tb = new Date(b.created_at || b.date || 0).getTime();
    return tb - ta;
  });
}

export function mergeWorkersLists(local: RegisteredLabour[], incoming: RegisteredLabour[]): RegisteredLabour[] {
  const byPhone = new Map<string, RegisteredLabour>();

  const applyWorker = (w: RegisteredLabour) => {
    if (!w || !w.phoneNumber) return;
    const prev = byPhone.get(w.phoneNumber);
    if (!prev) {
      byPhone.set(w.phoneNumber, { ...w });
      return;
    }

    const prevTime = new Date(prev.updatedAt || prev.registeredAt || 0).getTime();
    const nextTime = new Date(w.updatedAt || w.registeredAt || 0).getTime();
    const newest = nextTime >= prevTime ? w : prev;
    const older = nextTime >= prevTime ? prev : w;

    byPhone.set(w.phoneNumber, {
      ...older,
      ...newest,
      pinHash: newest.pinHash || older.pinHash,
      syncState: prev.syncState === 'synced' || w.syncState === 'synced' ? 'synced' : newest.syncState || older.syncState,
    });
  };

  local.forEach(applyWorker);
  incoming.forEach(applyWorker);

  return Array.from(byPhone.values()).sort((a, b) => {
    const ta = new Date(a.registeredAt || 0).getTime();
    const tb = new Date(b.registeredAt || 0).getTime();
    return tb - ta;
  });
}

export function mergeOffersLists(local: SiteDeploymentOffer[], incoming: SiteDeploymentOffer[]): SiteDeploymentOffer[] {
  const byId = new Map<string, SiteDeploymentOffer>();

  const applyOffer = (o: SiteDeploymentOffer) => {
    if (!o || !o.id) return;
    const prev = byId.get(o.id);
    if (!prev) {
      byId.set(o.id, { ...o });
      return;
    }
    const status =
      o.status !== 'pending' ? o.status : prev.status !== 'pending' ? prev.status : 'pending';
    byId.set(o.id, { ...prev, ...o, status });
  };

  local.forEach(applyOffer);
  incoming.forEach(applyOffer);

  return Array.from(byId.values()).sort((a, b) => {
    const ta = new Date(a.createdAt || 0).getTime();
    const tb = new Date(b.createdAt || 0).getTime();
    return tb - ta;
  });
}

export function mergeRetentionHolds(local: RetentionHoldRecord[], incoming: RetentionHoldRecord[]): RetentionHoldRecord[] {
  const bySite = new Map<string, RetentionHoldRecord>();

  const applyHold = (h: RetentionHoldRecord) => {
    if (!h || !h.siteKey) return;
    const prev = bySite.get(h.siteKey);
    if (!prev) {
      bySite.set(h.siteKey, { ...h });
      return;
    }
    const prevTs = new Date(prev.updatedAt || 0).getTime();
    const nextTs = new Date(h.updatedAt || 0).getTime();
    bySite.set(h.siteKey, nextTs >= prevTs ? { ...prev, ...h } : prev);
  };

  local.forEach(applyHold);
  incoming.forEach(applyHold);

  return Array.from(bySite.values()).sort((a, b) => {
    return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
  });
}

export function mergeDisputesLists(local: any[], incoming: any[]): any[] {
  const byId = new Map<string, any>();

  const applyDispute = (d: any) => {
    if (!d || !d.id) return;
    const prev = byId.get(d.id);
    if (!prev) {
      byId.set(d.id, { ...d });
      return;
    }
    const prevTs = new Date(prev.updatedAt || prev.createdAt || 0).getTime();
    const nextTs = new Date(d.updatedAt || d.createdAt || 0).getTime();
    byId.set(d.id, nextTs >= prevTs ? { ...prev, ...d } : prev);
  };

  local.forEach(applyDispute);
  incoming.forEach(applyDispute);

  return Array.from(byId.values()).sort((a, b) => {
    const ta = new Date(a.createdAt || 0).getTime();
    const tb = new Date(b.createdAt || 0).getTime();
    return tb - ta;
  });
}

export function mergeReplicaEvents(
  local: ReplicaEvent[],
  incoming: ReplicaEvent[],
  markIncomingSynced: boolean = true
): { merged: ReplicaEvent[]; newEventsCount: number } {
  const byId = new Map<string, ReplicaEvent>();
  local.forEach((ev) => {
    if (ev && ev.eventId) {
      byId.set(ev.eventId, ev);
    }
  });

  let newEventsCount = 0;
  incoming.forEach((ev) => {
    if (!ev || !ev.eventId) return;
    const existing = byId.get(ev.eventId);
    if (!existing) {
      newEventsCount++;
      byId.set(ev.eventId, {
        ...ev,
        syncedToMesh: markIncomingSynced ? true : ev.syncedToMesh,
      });
    } else if (markIncomingSynced && !existing.syncedToMesh) {
      byId.set(ev.eventId, { ...existing, syncedToMesh: true });
    }
  });

  const merged = Array.from(byId.values())
    .sort((a, b) => {
      const ta = new Date(a.hlcTimestamp || 0).getTime();
      const tb = new Date(b.hlcTimestamp || 0).getTime();
      if (tb !== ta) return tb - ta;
      if (b.lamportClock !== a.lamportClock) return b.lamportClock - a.lamportClock;
      return a.eventId.localeCompare(b.eventId);
    })
    .slice(0, 1500); // Bounded full replica window

  return { merged, newEventsCount };
}

export function mergeReplicaSnapshots(
  local: ReplicaSnapshot,
  incoming: Partial<ReplicaSnapshot>,
  markIncomingSynced: boolean = true
): { merged: ReplicaSnapshot; newEventsCount: number } {
  const eventsRes = mergeReplicaEvents(local.events || [], incoming.events || [], markIncomingSynced);
  const workers = mergeWorkersLists(local.workers || [], incoming.workers || []);
  const logs = mergeWorkLogLists(local.logs || [], incoming.logs || []);
  const offers = mergeOffersLists(local.offers || [], incoming.offers || []);
  const holds = mergeRetentionHolds(local.holds || [], incoming.holds || []);
  const disputes = mergeDisputesLists(local.disputes || [], incoming.disputes || []);

  const maxLamport = Math.max(
    local.lamportClock || 1,
    incoming.lamportClock || 1,
    ...eventsRes.merged.map((e) => e.lamportClock || 0)
  );

  const merged: ReplicaSnapshot = {
    nodeId: local.nodeId,
    lamportClock: maxLamport,
    events: eventsRes.merged,
    workers,
    logs,
    offers,
    holds,
    disputes,
    connectedPeers: incoming.connectedPeers ?? local.connectedPeers ?? 1,
    peerNodes: incoming.peerNodes ?? local.peerNodes ?? [],
    lastConvergedAt: new Date().toISOString(),
  };

  return { merged, newEventsCount: eventsRes.newEventsCount };
}
