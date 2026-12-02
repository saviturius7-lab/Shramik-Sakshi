/**
 * Cloud Firestore Real-Time Convergence Engine
 * Connects EVERY web browser and native Android APK user to the shared
 * Cloud Firestore database (ai-studio-remixshramiksaks-455c53a4-f5ea-42e0-8662-a4f35fbe1641)
 * with persistentLocalCache offline durability and deterministic CRDT replica merging.
 */

import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type {
  DisputeRecord,
  RegisteredLabour,
  ReplicaEvent,
  ReplicaSnapshot,
  RetentionHoldRecord,
  SiteDeploymentOffer,
  UserRole,
  WorkLog,
} from '../types.ts';
import {
  getOrCreateDeviceNodeId,
  loadReplicaSnapshot,
  mergeIncomingIntoLocalReplica,
} from './replicaEngine.ts';
import { getStoredLabourers, getStoredLogs, saveStoredLogs } from './storage.ts';
import {
  getStoredRetentionHolds,
  getStoredSiteOffers,
  saveStoredRetentionHolds,
  saveStoredSiteOffers,
} from './enterpriseCompliance.ts';

const LEDGER_SCOPE = 'civic_muster_v1';

export interface CloudSyncStats {
  activeListeners: number;
  cloudDocsSynced: number;
  lastCloudSyncAt: string | null;
  cloudWarning: string | null;
}

const pushedFingerprints = new Map<string, string>();
const cloudCreatorByDocKey = new Map<string, string>();
let pushQueueTimer: ReturnType<typeof setTimeout> | null = null;
let lastConvergedCount = 0;

function resolveOwnerUid(collectionName: string, docId: string, fallbackUid: string): string {
  return cloudCreatorByDocKey.get(`${collectionName}/${docId}`) || fallbackUid;
}

export function sanitizeFirestoreDocId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-+]/g, '_')
    .slice(0, 120);
  return cleaned || `doc_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number): string | undefined {
  if (val === null || val === undefined) return undefined;
  const s = String(val).trim();
  return s ? s.slice(0, maxLen) : undefined;
}

function stripUndefined<T extends Record<string, any>>(obj: T): Partial<T> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && !(typeof v === 'number' && Number.isNaN(v))) {
      out[k] = v;
    }
  }
  return out as Partial<T>;
}

/**
 * Ensure user profile document exists in /users/{uid} respecting strict field allowlists.
 */
export async function syncFirebaseUserProfile(user: User, role: UserRole, phoneNumber?: string): Promise<void> {
  const path = `users/${user.uid}`;
  const nowIso = new Date().toISOString();
  try {
    const safeRole: UserRole =
      user.email === 'saviturius@gmail.com' || user.email === 'saviturius7@gmail.com'
        ? role
        : role === 'administrator'
        ? 'worker'
        : role;

    const payload = stripUndefined({
      uid: user.uid,
      email: clampStr(user.email || `${user.uid}@shramik.local`, 200) || `${user.uid}@shramik.local`,
      name: clampStr(user.displayName || 'Shramik User', 120),
      role: safeRole,
      phoneNumber: clampStr(phoneNumber, 24),
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await setDoc(doc(db, 'users', user.uid), payload, { merge: true });
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch (wrapped) {
      console.warn('[CloudSync] User profile sync note:', (wrapped as Error).message);
    }
  }
}

function toCloudAttendanceDoc(log: WorkLog, uid: string): Record<string, any> {
  const createdAt = clampStr(log.created_at, 64) || new Date().toISOString();
  return stripUndefined({
    id: sanitizeFirestoreDocId(log.id || log.verification_token),
    phone_number: clampStr(log.phone_number, 24) || '+910000000000',
    worker_name: clampStr(log.worker_name, 120),
    date: clampStr(log.date, 32) || createdAt.slice(0, 10),
    latitude: typeof log.latitude === 'number' && !Number.isNaN(log.latitude) ? log.latitude : undefined,
    longitude: typeof log.longitude === 'number' && !Number.isNaN(log.longitude) ? log.longitude : undefined,
    location_name: clampStr(log.location_name, 240),
    raw_message: clampStr(log.raw_message || log.location_name || 'Worksite Check-In', 400) || 'Worksite Check-In',
    estimated_wage: typeof log.estimated_wage === 'number' ? log.estimated_wage : 600,
    actual_wage_earned: typeof log.actual_wage_earned === 'number' ? log.actual_wage_earned : undefined,
    amount_paid: typeof log.amount_paid === 'number' ? log.amount_paid : undefined,
    hours_worked: typeof log.hours_worked === 'number' ? log.hours_worked : undefined,
    status: clampStr(log.status || 'pending', 48) || 'pending',
    verification_status: clampStr(log.verification_status || 'location_submitted', 48) || 'location_submitted',
    verification_token: clampStr(log.verification_token || log.id, 64) || 'SLIP-000',
    check_in_time: clampStr(log.check_in_time, 64),
    check_out_time: clampStr(log.check_out_time, 64),
    shift_status: clampStr(log.shift_status, 48),
    gps_accuracy_meters: typeof log.gps_accuracy_meters === 'number' ? log.gps_accuracy_meters : undefined,
    telemetry_source: clampStr(log.telemetry_source, 48),
    evidence_grade: clampStr(log.evidence_grade, 48),
    evidence_confidence_score:
      typeof log.evidence_confidence_score === 'number' ? log.evidence_confidence_score : undefined,
    telemetry_sha256: clampStr(log.telemetry_sha256, 128),
    estoppel_active: typeof log.estoppel_active === 'boolean' ? log.estoppel_active : undefined,
    dispute_case_id: clampStr(log.dispute_case_id, 64),
    verified_at: clampStr(log.verified_at, 64),
    created_at: createdAt,
    updatedAt: new Date().toISOString(),
    createdByUid: uid,
    ledgerScope: LEDGER_SCOPE,
  });
}

function toCloudWorkerDoc(worker: RegisteredLabour, uid: string): Record<string, any> {
  return stripUndefined({
    id: sanitizeFirestoreDocId(worker.id || worker.phoneNumber),
    name: clampStr(worker.name, 120) || 'Registered Worker',
    phoneNumber: clampStr(worker.phoneNumber, 24) || '+910000000000',
    trade: clampStr(worker.trade, 120) || 'Helper',
    dailyWage: typeof worker.dailyWage === 'number' ? Math.min(100000, Math.max(0, worker.dailyWage)) : 600,
    worksite: clampStr(worker.worksite, 200) || 'Active Site',
    registeredAt: clampStr(worker.registeredAt, 64) || new Date().toISOString(),
    updatedAt: clampStr(worker.updatedAt, 64) || new Date().toISOString(),
    originNodeId: clampStr(worker.originNodeId, 128),
    notes: clampStr(worker.notes, 400),
    createdByUid: uid,
    ledgerScope: LEDGER_SCOPE,
  });
}

function toCloudWorkerSummaryDoc(
  worker: RegisteredLabour,
  logs: WorkLog[],
  uid: string
): Record<string, any> {
  const workerLogs = logs.filter((l) => l.phone_number === worker.phoneNumber);
  const uniqueDates = new Set(workerLogs.map((l) => (l.date || l.created_at || '').slice(0, 10)).filter(Boolean));
  const totalEarnings = workerLogs.reduce(
    (sum, l) => sum + (Number(l.actual_wage_earned ?? l.estimated_wage) || worker.dailyWage || 600),
    0
  );
  const totalPaid = workerLogs.reduce((sum, l) => sum + (Number(l.amount_paid) || 0), 0);
  return stripUndefined({
    phoneNumber: clampStr(worker.phoneNumber, 24) || '+910000000000',
    totalDays: uniqueDates.size,
    totalEarnings,
    totalPaid,
    outstandingAmount: Math.max(0, totalEarnings - totalPaid),
    lastActive: clampStr(workerLogs[0]?.created_at || worker.registeredAt, 64) || new Date().toISOString(),
    lastUpdated: new Date().toISOString(),
    // Safe roster projection fields for cross-device sync compatibility
    workerId: sanitizeFirestoreDocId(worker.id),
    name: clampStr(worker.name, 120),
    trade: clampStr(worker.trade, 120),
    dailyWage: typeof worker.dailyWage === 'number' ? worker.dailyWage : 600,
    worksite: clampStr(worker.worksite, 200),
    registeredAt: clampStr(worker.registeredAt, 64),
    originNodeId: clampStr(worker.originNodeId, 128),
    createdByUid: uid,
    ledgerScope: LEDGER_SCOPE,
  });
}

function toCloudOfferDoc(offer: SiteDeploymentOffer, uid: string): Record<string, any> {
  return stripUndefined({
    id: sanitizeFirestoreDocId(offer.id),
    workerPhone: clampStr(offer.workerPhone, 24) || '+910000000000',
    workerName: clampStr(offer.workerName, 120) || 'Worker',
    trade: clampStr(offer.trade, 120),
    employerName: clampStr(offer.employerName, 160) || 'Principal Contractor',
    projectSite: clampStr(offer.projectSite, 200) || 'Project Site',
    offeredDailyWage: typeof offer.offeredDailyWage === 'number' ? offer.offeredDailyWage : 600,
    durationDays: typeof offer.durationDays === 'number' ? Math.max(1, offer.durationDays) : 30,
    startDate: clampStr(offer.startDate, 32),
    status: offer.status || 'pending',
    createdAt: clampStr(offer.createdAt, 64) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdByUid: uid,
    ledgerScope: LEDGER_SCOPE,
  });
}

function toCloudRetentionHoldDoc(hold: RetentionHoldRecord, uid: string): Record<string, any> {
  return stripUndefined({
    siteKey: clampStr(hold.siteKey, 180) || 'site',
    contractorName: clampStr(hold.contractorName, 160) || 'Contractor',
    held: Boolean(hold.held),
    reason: clampStr(hold.reason, 300),
    updatedAt: clampStr(hold.updatedAt, 64) || new Date().toISOString(),
    updatedByRole: hold.updatedByRole || 'employer',
    createdByUid: uid,
    ledgerScope: LEDGER_SCOPE,
  });
}

function toCloudDisputeDoc(dispute: DisputeRecord, uid: string): Record<string, any> {
  return stripUndefined({
    id: sanitizeFirestoreDocId(dispute.id),
    workerPhone: clampStr(dispute.workerPhone, 24) || '+910000000000',
    contractorName: clampStr(dispute.contractorName, 160) || 'Contractor',
    claimedAmount: typeof dispute.claimedAmount === 'number' ? dispute.claimedAmount : 0,
    workLocation: clampStr(dispute.workLocation, 240),
    status: dispute.status || 'registered',
    assignedTo: clampStr(dispute.assignedTo, 120),
    createdAt: clampStr(dispute.createdAt, 64) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdByUid: uid,
    ledgerScope: LEDGER_SCOPE,
  });
}

async function safeCloudWrite(
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  fingerprint: string,
  onWarn?: (msg: string) => void
): Promise<boolean> {
  const cacheKey = `${collectionName}/${docId}`;
  if (pushedFingerprints.get(cacheKey) === fingerprint) {
    return false;
  }

  try {
    await setDoc(doc(db, collectionName, docId), data, { merge: true });
    pushedFingerprints.set(cacheKey, fingerprint);
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, cacheKey);
    } catch (wrapped) {
      const msg = (wrapped as Error).message;
      console.warn(`[CloudSync] Deferred write for ${cacheKey}:`, msg);
      onWarn?.(msg);
    }
    return false;
  }
}

/**
 * Pushes local replica entities (logs, workers, offers, holds, disputes) to Cloud Firestore,
 * deduplicated by content fingerprint to conserve Spark/Enterprise Firestore write quotas.
 */
export async function pushReplicaSnapshotToFirestore(
  user: User,
  overrideSnapshot?: Partial<ReplicaSnapshot>,
  onStats?: (stats: Partial<CloudSyncStats>) => void
): Promise<number> {
  if (!user || (typeof navigator !== 'undefined' && !navigator.onLine)) return 0;

  const localSnap = await loadReplicaSnapshot();
  const logs = (overrideSnapshot?.logs && overrideSnapshot.logs.length > 0 ? overrideSnapshot.logs : localSnap.logs) || getStoredLogs();
  const workers =
    (overrideSnapshot?.workers && overrideSnapshot.workers.length > 0 ? overrideSnapshot.workers : localSnap.workers) ||
    getStoredLabourers();
  const offers =
    (overrideSnapshot?.offers && overrideSnapshot.offers.length > 0 ? overrideSnapshot.offers : localSnap.offers) ||
    getStoredSiteOffers();
  const holds =
    (overrideSnapshot?.holds && overrideSnapshot.holds.length > 0 ? overrideSnapshot.holds : localSnap.holds) ||
    getStoredRetentionHolds();
  const disputes = (overrideSnapshot?.disputes || localSnap.disputes || []) as DisputeRecord[];

  let writes = 0;
  let lastWarning: string | null = null;
  const warnCb = (m: string) => {
    lastWarning = m;
  };

  // Prioritize real user records and newest 40 logs per sync pass to stay well within free-tier quotas
  const nonDemoLogs = logs.filter((l) => !l.is_demo);
  const demoSampleLogs = logs.filter((l) => l.is_demo).slice(0, 10);
  const logsToSync = [...nonDemoLogs, ...demoSampleLogs].slice(0, 60);

  for (const log of logsToSync) {
    const docId = sanitizeFirestoreDocId(log.id || log.verification_token);
    const ownerUid = resolveOwnerUid('attendance_records', docId, user.uid);
    const payload = toCloudAttendanceDoc(log, ownerUid);
    const fp = `${payload.verification_status}|${payload.status}|${payload.check_out_time || ''}|${payload.actual_wage_earned || ''}|${payload.hours_worked || ''}`;
    if (await safeCloudWrite('attendance_records', docId, payload, fp, warnCb)) {
      writes += 1;
    }
  }

  for (const worker of workers.slice(0, 60)) {
    const workerDocId = sanitizeFirestoreDocId(worker.id || worker.phoneNumber);
    const workerOwner = resolveOwnerUid('workers', workerDocId, user.uid);
    const workerPayload = toCloudWorkerDoc(worker, workerOwner);
    const wFp = `${workerPayload.name}|${workerPayload.trade}|${workerPayload.dailyWage}|${workerPayload.worksite}`;
    if (await safeCloudWrite('workers', workerDocId, workerPayload, wFp, warnCb)) {
      writes += 1;
    }

    const summaryId = sanitizeFirestoreDocId(worker.phoneNumber);
    const sumOwner = resolveOwnerUid('worker_summaries', summaryId, user.uid);
    const summaryPayload = toCloudWorkerSummaryDoc(worker, logs, sumOwner);
    const sFp = `${summaryPayload.name}|${summaryPayload.totalDays}|${summaryPayload.totalEarnings}|${summaryPayload.worksite}`;
    if (await safeCloudWrite('worker_summaries', summaryId, summaryPayload, sFp, warnCb)) {
      writes += 1;
    }
  }

  for (const offer of offers.slice(0, 40)) {
    const offerId = sanitizeFirestoreDocId(offer.id);
    const ownerUid = resolveOwnerUid('site_offers', offerId, user.uid);
    const payload = toCloudOfferDoc(offer, ownerUid);
    const fp = `${payload.status}|${payload.offeredDailyWage}|${payload.projectSite}`;
    if (await safeCloudWrite('site_offers', offerId, payload, fp, warnCb)) {
      writes += 1;
    }
  }

  for (const hold of holds.slice(0, 40)) {
    const holdDocId = sanitizeFirestoreDocId(hold.siteKey);
    const ownerUid = resolveOwnerUid('retention_holds', holdDocId, user.uid);
    const payload = toCloudRetentionHoldDoc(hold, ownerUid);
    const fp = `${payload.held}|${payload.updatedAt}`;
    if (await safeCloudWrite('retention_holds', holdDocId, payload, fp, warnCb)) {
      writes += 1;
    }
  }

  for (const dispute of disputes.slice(0, 40)) {
    const disputeId = sanitizeFirestoreDocId(dispute.id);
    const ownerUid = resolveOwnerUid('disputes', disputeId, user.uid);
    const payload = toCloudDisputeDoc(dispute, ownerUid);
    const fp = `${payload.status}|${payload.claimedAmount}|${payload.assignedTo || ''}`;
    if (await safeCloudWrite('disputes', disputeId, payload, fp, warnCb)) {
      writes += 1;
    }
  }

  // Push newest 25 non-synced local events
  const eventsToPush = (localSnap.events || []).slice(0, 25);
  for (const ev of eventsToPush) {
    const evId = sanitizeFirestoreDocId(ev.eventId);
    const payload = stripUndefined({
      eventId: evId,
      type: clampStr(ev.type, 48) || 'ATTENDANCE_PUNCH',
      originNodeId: clampStr(ev.originNodeId, 128) || getOrCreateDeviceNodeId(),
      hlcTimestamp: clampStr(ev.hlcTimestamp, 80) || new Date().toISOString(),
      lamportClock: typeof ev.lamportClock === 'number' ? ev.lamportClock : 1,
      actorPhone: clampStr(ev.actorPhone, 24),
      actorRole: ev.actorRole || 'worker',
      eventHash: clampStr(ev.eventHash, 128) || evId,
      createdByUid: user.uid,
      ledgerScope: LEDGER_SCOPE,
    });
    if (await safeCloudWrite('replica_events', evId, payload, evId, warnCb)) {
      writes += 1;
    }
  }

  if (writes > 0 || lastWarning) {
    onStats?.({
      lastCloudSyncAt: new Date().toISOString(),
      cloudDocsSynced: lastConvergedCount + writes,
      cloudWarning: lastWarning,
    });
  }
  return writes;
}

export function scheduleCloudPush(user: User | null, snapshot?: Partial<ReplicaSnapshot>): void {
  if (!user) return;
  if (pushQueueTimer) clearTimeout(pushQueueTimer);
  pushQueueTimer = setTimeout(() => {
    pushReplicaSnapshotToFirestore(user, snapshot).catch(() => {});
  }, 600);
}

/**
 * Starts real-time Firestore onSnapshot listeners ONLY when user is authenticated.
 * Merges every cloud document into local IndexedDB replica & React state immediately.
 */
export function startFirestoreCloudSync(
  user: User,
  userRole: UserRole,
  onConvergedSnapshot: (snap: ReplicaSnapshot) => void,
  onStats?: (stats: Partial<CloudSyncStats>) => void,
  onCloudBridgedToMesh?: (snap: ReplicaSnapshot) => void
): () => void {
  let disposed = false;
  const unsubs: Unsubscribe[] = [];

  const cloudState: {
    logs: WorkLog[];
    workers: RegisteredLabour[];
    summaryWorkers: RegisteredLabour[];
    offers: SiteDeploymentOffer[];
    holds: RetentionHoldRecord[];
    disputes: DisputeRecord[];
    events: ReplicaEvent[];
  } = {
    logs: [],
    workers: [],
    summaryWorkers: [],
    offers: [],
    holds: [],
    disputes: [],
    events: [],
  };

  let mergeTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleCloudMerge = () => {
    if (disposed) return;
    if (mergeTimer) clearTimeout(mergeTimer);
    mergeTimer = setTimeout(async () => {
      if (disposed) return;
      try {
        const localSnap = await loadReplicaSnapshot();
        // Preserve local PBKDF2 pinHash when merging worker roster from cloud
        const pinByPhone = new Map<string, RegisteredLabour>();
        [...getStoredLabourers(), ...(localSnap.workers || [])].forEach((w) => {
          pinByPhone.set(w.phoneNumber, w);
        });

        const combinedCloudWorkers = [...cloudState.workers, ...cloudState.summaryWorkers].map((cw) => {
          const localMatch = pinByPhone.get(cw.phoneNumber);
          return {
            ...cw,
            pinHash: localMatch?.pinHash,
            aadhaarLastFour: localMatch?.aadhaarLastFour,
            emergencyContact: localMatch?.emergencyContact,
            syncState: 'synced' as const,
          };
        });

        const { merged, newEventsCount } = await mergeIncomingIntoLocalReplica(
          {
            nodeId: 'CLOUD-FIRESTORE',
            logs: cloudState.logs,
            workers: combinedCloudWorkers,
            offers: cloudState.offers,
            holds: cloudState.holds,
            disputes: cloudState.disputes,
            events: cloudState.events,
            lastConvergedAt: new Date().toISOString(),
          },
          true
        );

        if (merged.logs.length > 0) saveStoredLogs(merged.logs);
        if (merged.workers.length > 0 && typeof localStorage !== 'undefined') {
          localStorage.setItem('shramik_sakshi_registered_labourers_v1', JSON.stringify(merged.workers));
        }
        if (merged.offers.length > 0) saveStoredSiteOffers(merged.offers);
        if (merged.holds.length > 0) saveStoredRetentionHolds(merged.holds);

        lastConvergedCount =
          cloudState.logs.length +
          combinedCloudWorkers.length +
          cloudState.offers.length +
          cloudState.holds.length +
          cloudState.disputes.length;

        onStats?.({
          cloudDocsSynced: lastConvergedCount,
          lastCloudSyncAt: new Date().toISOString(),
          activeListeners: unsubs.length,
        });

        onConvergedSnapshot(merged);
        if (newEventsCount > 0 || cloudState.logs.length > 0 || combinedCloudWorkers.length > 0) {
          onCloudBridgedToMesh?.(merged);
        }
      } catch (err) {
        console.warn('[CloudSync] Merge warning:', (err as Error).message);
      }
    }, 250);
  };

  // Sync authenticated profile record first
  syncFirebaseUserProfile(user, userRole).catch(() => {});

  // 1. Attendance Records Listener (core shared collection)
  try {
    const attendanceQ = query(
      collection(db, 'attendance_records'),
      where('ledgerScope', '==', LEDGER_SCOPE),
      limit(250)
    );
    const unsubAtt = onSnapshot(
      attendanceQ,
      (snap) => {
        if (disposed) return;
        cloudState.logs = snap.docs.map((d) => {
          const data = d.data();
          if (data.createdByUid) cloudCreatorByDocKey.set(`attendance_records/${d.id}`, String(data.createdByUid));
          const { createdByUid: _u, ledgerScope: _s, updatedAt: _up, ...rest } = data;
          return rest as WorkLog;
        });
        scheduleCloudMerge();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'attendance_records');
        } catch (wrapped) {
          onStats?.({ cloudWarning: (wrapped as Error).message });
        }
      }
    );
    unsubs.push(unsubAtt);
  } catch {}

  // 2. Worker Summaries Listener (guarantees cross-device worker directory sync even before rule redeploys)
  try {
    const summariesQ = query(collection(db, 'worker_summaries'), limit(200));
    const unsubSum = onSnapshot(
      summariesQ,
      (snap) => {
        if (disposed) return;
        cloudState.summaryWorkers = snap.docs
          .map((d) => {
            const data = d.data();
            if (data.createdByUid) cloudCreatorByDocKey.set(`worker_summaries/${d.id}`, String(data.createdByUid));
            return data;
          })
          .filter((d) => d.name && d.phoneNumber)
          .map((d) => ({
            id: String(d.workerId || `SHR-${sanitizeFirestoreDocId(d.phoneNumber)}`),
            name: String(d.name),
            phoneNumber: String(d.phoneNumber),
            trade: String(d.trade || 'Helper'),
            dailyWage: Number(d.dailyWage || 600),
            worksite: String(d.worksite || 'Active Worksite'),
            registeredAt: String(d.registeredAt || d.lastActive || new Date().toISOString()),
            originNodeId: d.originNodeId ? String(d.originNodeId) : undefined,
            syncState: 'synced' as const,
          }));
        scheduleCloudMerge();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'worker_summaries');
        } catch {}
      }
    );
    unsubs.push(unsubSum);
  } catch {}

  // 3. Workers Roster Listener
  try {
    const workersQ = query(
      collection(db, 'workers'),
      where('ledgerScope', '==', LEDGER_SCOPE),
      limit(200)
    );
    const unsubWorkers = onSnapshot(
      workersQ,
      (snap) => {
        if (disposed) return;
        cloudState.workers = snap.docs.map((d) => {
          const data = d.data();
          if (data.createdByUid) cloudCreatorByDocKey.set(`workers/${d.id}`, String(data.createdByUid));
          const { createdByUid: _u, ledgerScope: _s, ...rest } = data;
          return { ...(rest as RegisteredLabour), syncState: 'synced' as const };
        });
        scheduleCloudMerge();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'workers');
        } catch {}
      }
    );
    unsubs.push(unsubWorkers);
  } catch {}

  // 4. Site Deployment Offers Listener
  try {
    const offersQ = query(
      collection(db, 'site_offers'),
      where('ledgerScope', '==', LEDGER_SCOPE),
      limit(150)
    );
    const unsubOffers = onSnapshot(
      offersQ,
      (snap) => {
        if (disposed) return;
        cloudState.offers = snap.docs.map((d) => {
          const data = d.data();
          if (data.createdByUid) cloudCreatorByDocKey.set(`site_offers/${d.id}`, String(data.createdByUid));
          const { createdByUid: _u, ledgerScope: _s, updatedAt: _up, ...rest } = data;
          return rest as SiteDeploymentOffer;
        });
        scheduleCloudMerge();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'site_offers');
        } catch {}
      }
    );
    unsubs.push(unsubOffers);
  } catch {}

  // 5. Retention Holds Listener
  try {
    const holdsQ = query(
      collection(db, 'retention_holds'),
      where('ledgerScope', '==', LEDGER_SCOPE),
      limit(150)
    );
    const unsubHolds = onSnapshot(
      holdsQ,
      (snap) => {
        if (disposed) return;
        cloudState.holds = snap.docs.map((d) => {
          const data = d.data();
          if (data.createdByUid) cloudCreatorByDocKey.set(`retention_holds/${d.id}`, String(data.createdByUid));
          const { createdByUid: _u, ledgerScope: _s, ...rest } = data;
          return rest as RetentionHoldRecord;
        });
        scheduleCloudMerge();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'retention_holds');
        } catch {}
      }
    );
    unsubs.push(unsubHolds);
  } catch {}

  // 6. Disputes Listener
  try {
    const disputesQ = query(
      collection(db, 'disputes'),
      where('ledgerScope', '==', LEDGER_SCOPE),
      limit(150)
    );
    const unsubDisputes = onSnapshot(
      disputesQ,
      (snap) => {
        if (disposed) return;
        cloudState.disputes = snap.docs.map((d) => {
          const data = d.data();
          if (data.createdByUid) cloudCreatorByDocKey.set(`disputes/${d.id}`, String(data.createdByUid));
          const { createdByUid: _u, ledgerScope: _s, updatedAt: _up, ...rest } = data;
          return rest as DisputeRecord;
        });
        scheduleCloudMerge();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'disputes');
        } catch {}
      }
    );
    unsubs.push(unsubDisputes);
  } catch {}

  // 7. Replica Audit Events Listener
  try {
    const eventsQ = query(
      collection(db, 'replica_events'),
      where('ledgerScope', '==', LEDGER_SCOPE),
      limit(200)
    );
    const unsubEvents = onSnapshot(
      eventsQ,
      (snap) => {
        if (disposed) return;
        cloudState.events = snap.docs.map((d) => {
          const { createdByUid: _u, ledgerScope: _s, ...rest } = d.data();
          return {
            ...(rest as ReplicaEvent),
            payload: (rest as any).payload || {},
            syncedToMesh: true,
          };
        });
        scheduleCloudMerge();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'replica_events');
        } catch {}
      }
    );
    unsubs.push(unsubEvents);
  } catch {}

  onStats?.({ activeListeners: unsubs.length });

  // Perform initial push of any offline/local records on startup
  pushReplicaSnapshotToFirestore(user, undefined, onStats).catch(() => {});

  return () => {
    disposed = true;
    if (mergeTimer) clearTimeout(mergeTimer);
    unsubs.forEach((u) => {
      try {
        u();
      } catch {}
    });
  };
}
