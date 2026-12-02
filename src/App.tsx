import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  WorkLog,
  UserRole,
  RegisteredLabour,
  RetentionHoldRecord,
  SiteDeploymentOffer,
  SignedInAccount,
  ReplicaSnapshot,
  VerificationStatus,
} from './types';
import { 
  getStoredLogs, resetStoredLogs, saveStoredLogs, initOfflineSyncEngine, 
  getActiveShiftForWorker, getStoredLabourers, fetchAllLabourers 
} from './services/storage';
import {
  getStoredRetentionHolds,
  saveStoredRetentionHolds,
  getStoredSiteOffers,
  saveStoredSiteOffers,
} from './services/enterpriseCompliance';
import { getActiveSignedInAccount, saveActiveSignedInAccount } from './services/offlineAuth';
import { startMeshRealtimeSync, convergeWithMesh } from './services/replicaSyncClient';
import { recordLocalReplicaEvent } from './services/replicaEngine';
import { Header } from './components/Header';
import { NetworkSyncRibbon } from './components/NetworkSyncRibbon';
import { Sidebar } from './components/Sidebar';
import { FieldTelegraphStation } from './components/FieldTelegraphStation';
import { MetricsOverview } from './components/MetricsOverview';
import { WorkerProfile } from './components/WorkerProfile';
import { LiveMap, SelectedMapPinPayload } from './components/LiveMap';
import { LedgerTable } from './components/LedgerTable';
import { EnterpriseComplianceConsole } from './components/EnterpriseComplianceConsole';
import { WorkforceTalentBench } from './components/WorkforceTalentBench';
import { DigitalReceiptModal } from './components/DigitalReceiptModal';
import { LabourRegistrationModal } from './components/LabourRegistrationModal';
import { SignInModal } from './components/SignInModal';
import { AdminLockModal } from './components/AdminLockModal';
import { MeshReplicaModal } from './components/MeshReplicaModal';
import { TutorialModal } from './components/TutorialModal';
import { AndroidInstallModal } from './components/AndroidInstallModal';
import { usePWAInstall } from './hooks/usePWAInstall';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { FirebaseProvider, useFirebase } from './context/FirebaseContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  pushReplicaSnapshotToFirestore,
  scheduleCloudPush,
  startFirestoreCloudSync,
} from './services/cloudFirestoreSync';
import { fetchWithAuth, obtainAuthSession, clearAuthSession } from './services/auth';
import { CheckSquare, ListFilter, UserCheck, Map, LayoutGrid, Building2, Award, HardHat, ClipboardCheck, Smartphone } from 'lucide-react';

import { BoidsCanvas } from './components/BoidsCanvas';
import { Illustration } from './components/illustrations/Illustration';
import { triggerEnvironmentCelebration } from './utils/envEvents';

type ActiveViewTab = 'all' | 'attendance' | 'register' | 'worker' | 'map' | 'compliance' | 'talent';

const AppContent: React.FC = () => {
  const { language, t } = useLanguage();
  const { firebaseUser, isAuthReady, setCloudStats } = useFirebase();
  const lastMeshBridgeAtRef = useRef<number>(0);
  const [logs, setLogs] = useState<WorkLog[]>([]);
  const [workersRegistry, setWorkersRegistry] = useState<RegisteredLabour[]>(() => getStoredLabourers());
  const [retentionHolds, setRetentionHolds] = useState<RetentionHoldRecord[]>(() => getStoredRetentionHolds());
  const [siteOffers, setSiteOffers] = useState<SiteDeploymentOffer[]>(() => getStoredSiteOffers());
  const [userRole, setUserRole] = useState<UserRole>('worker');
  const [activeAccount, setActiveAccount] = useState<SignedInAccount | null>(() => getActiveSignedInAccount());
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);
  const [selectedWorker, setSelectedWorker] = useState<string>(() => getActiveSignedInAccount()?.phoneNumber || 'All Workers');
  const [selectedReceiptLog, setSelectedReceiptLog] = useState<WorkLog | null>(null);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState<boolean>(false);
  const [isSignInModalOpen, setIsSignInModalOpen] = useState<boolean>(false);
  const [isAdminLockOpen, setIsAdminLockOpen] = useState<boolean>(false);
  const [isMeshModalOpen, setIsMeshModalOpen] = useState<boolean>(false);

  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(false);
  const [tutorialRole, setTutorialRole] = useState<'worker' | 'admin'>('worker');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [selectedMapPin, setSelectedMapPin] = useState<SelectedMapPinPayload | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveViewTab>(() => {
    if (typeof window === 'undefined') return 'all';
    const action = new URLSearchParams(window.location.search).get('action');
    if (action === 'mark') return 'attendance';
    if (action === 'slips') return 'worker';
    return 'all';
  });
  const [isInstallModalOpen, setIsInstallModalOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      window.location.pathname === '/install' ||
      params.get('install') === '1' ||
      params.get('install') === 'true'
    );
  });

  const { isInstalled, canInstall, isAndroid, isNativeApp, promptInstall } = usePWAInstall();

  const handleOpenTutorial = (role: 'worker' | 'admin' = 'worker') => {
    setTutorialRole(role);
    setIsTutorialOpen(true);
  };

  // Sync logs, workers, compliance holds, and recruitment offers
  const fetchLogs = async () => {
    try {
      const res = await fetchWithAuth('/api/logs', {
        headers: {
          'x-user-role': userRole,
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.logs && Array.isArray(data.logs)) {
          setLogs(data.logs);
          saveStoredLogs(data.logs);
          return;
        }
      }
    } catch {
      // Fallback to client storage
    }
    const local = getStoredLogs();
    setLogs(local);
  };

  const fetchEnterpriseState = async () => {
    try {
      const [workersList, holdsRes, offersRes] = await Promise.all([
        fetchAllLabourers(),
        fetchWithAuth('/api/compliance/holds').catch(() => null),
        fetchWithAuth('/api/recruitment/offers').catch(() => null),
      ]);
      setWorkersRegistry(workersList);
      if (holdsRes && holdsRes.ok) {
        const holdsData = await holdsRes.json();
        if (Array.isArray(holdsData.holds)) {
          setRetentionHolds(holdsData.holds);
          saveStoredRetentionHolds(holdsData.holds);
        }
      }
      if (offersRes && offersRes.ok) {
        const offersData = await offersRes.json();
        if (Array.isArray(offersData.offers)) {
          setSiteOffers(offersData.offers);
          saveStoredSiteOffers(offersData.offers);
        }
      }
    } catch {
      // Offline fallback already loaded in initial state
    }
  };

  const applyConvergedSnapshot = (snap: ReplicaSnapshot) => {
    if (Array.isArray(snap.logs) && snap.logs.length > 0) {
      setLogs(snap.logs);
      saveStoredLogs(snap.logs);
    }
    if (Array.isArray(snap.workers) && snap.workers.length > 0) {
      setWorkersRegistry(snap.workers);
    }
    if (Array.isArray(snap.offers) && snap.offers.length > 0) {
      setSiteOffers(snap.offers);
      saveStoredSiteOffers(snap.offers);
    }
    if (Array.isArray(snap.holds)) {
      setRetentionHolds(snap.holds);
      saveStoredRetentionHolds(snap.holds);
    }
  };

  useEffect(() => {
    let active = true;
    obtainAuthSession(userRole)
      .then(() => {
        if (!active) return;
        fetchLogs();
        fetchEnterpriseState();
      })
      .catch(() => {
        fetchLogs();
      });
    const cleanupSync = initOfflineSyncEngine(userRole);
    const cleanupMesh = startMeshRealtimeSync(userRole, (snap) => {
      if (!active) return;
      applyConvergedSnapshot(snap);
    });
    const interval = setInterval(fetchLogs, 6000);
    return () => {
      active = false;
      cleanupSync();
      cleanupMesh();
      clearInterval(interval);
    };
  }, [userRole]);

  // Real-Time Cloud Firestore Convergence (bridges Web browser, PWA, and Native Android APK)
  useEffect(() => {
    if (!isAuthReady || !firebaseUser) return;
    let active = true;

    const stopCloudSync = startFirestoreCloudSync(
      firebaseUser,
      userRole,
      (snap) => {
        if (!active) return;
        applyConvergedSnapshot(snap);
      },
      (partialStats) => {
        if (!active) return;
        setCloudStats((prev) => ({ ...prev, ...partialStats }));
      },
      () => {
        if (!active) return;
        const now = Date.now();
        if (now - lastMeshBridgeAtRef.current > 3500) {
          lastMeshBridgeAtRef.current = now;
          convergeWithMesh(userRole).catch(() => {});
        }
      }
    );

    return () => {
      active = false;
      stopCloudSync();
    };
  }, [isAuthReady, firebaseUser, userRole, setCloudStats]);

  // Push local changes to Cloud Firestore automatically when signed in
  useEffect(() => {
    if (!isAuthReady || !firebaseUser) return;
    if (logs.length === 0 && workersRegistry.length === 0 && siteOffers.length === 0 && retentionHolds.length === 0) {
      return;
    }
    scheduleCloudPush(firebaseUser, {
      logs,
      workers: workersRegistry,
      offers: siteOffers,
      holds: retentionHolds,
    });
  }, [isAuthReady, firebaseUser, logs, workersRegistry, siteOffers, retentionHolds]);

  const handleRequestRoleSwitch = (targetRole: UserRole) => {
    if (targetRole === 'administrator' && !isAdminUnlocked) {
      setIsAdminLockOpen(true);
      return;
    }
    if (userRole === 'administrator' && targetRole !== 'administrator') {
      setIsAdminUnlocked(false);
      clearAuthSession();
      obtainAuthSession(targetRole).catch(() => {});
    }
    setUserRole(targetRole);
  };

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  const handleRefresh = async () => {
    const tasks: Array<Promise<unknown>> = [
      fetchLogs(),
      fetchEnterpriseState(),
      convergeWithMesh(userRole).then((s) => s && applyConvergedSnapshot(s)),
    ];
    if (firebaseUser) {
      tasks.push(
        pushReplicaSnapshotToFirestore(
          firebaseUser,
          { logs, workers: workersRegistry, offers: siteOffers, holds: retentionHolds },
          (partial) => setCloudStats((prev) => ({ ...prev, ...partial }))
        )
      );
    }
    await Promise.all(tasks);
    triggerToast(
      firebaseUser
        ? '✓ Register converged across Cloud Firestore & peer devices.'
        : '✓ Register converged across connected peer devices.'
    );
  };

  const handleResetData = async () => {
    if (userRole !== 'administrator') {
      triggerToast('⚠️ Only Administrators are permitted to reset data.');
      return;
    }
    try {
      const res = await fetchWithAuth('/api/reset', { 
        method: 'POST',
        headers: {
          'x-user-role': userRole,
        },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        triggerToast(`Reset failed: ${errData.error || 'Unauthorized'}`);
        return;
      }
    } catch {
      // Ignored
    }
    const fresh = resetStoredLogs();
    setLogs(fresh);
    setSelectedWorker('All Workers');
    triggerToast('✓ Records reset to sample data.');
  };

  const handleAttendanceAction = async (id: string, action: 'acknowledge' | 'dispute') => {
    const newStatus: VerificationStatus = action === 'acknowledge' ? 'attendance_acknowledged' : 'attendance_disputed';
    const nextShortStatus: VerificationStatus = action === 'acknowledge' ? 'verified' : 'disputed';
    try {
      const res = await fetchWithAuth('/api/attendance/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': userRole,
        },
        body: JSON.stringify({ attendanceId: id, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (action === 'acknowledge') {
          triggerEnvironmentCelebration('verification');
        }
        triggerToast(action === 'acknowledge' ? 'Attendance acknowledged by supervisor' : 'Attendance flagged as disputed');
        await fetchLogs();
        return;
      } else {
        triggerToast(`Notice: ${data.error || 'Action failed'}`);
        return;
      }
    } catch {
      // Offline / network disruption fallback: update local replica and queue sync
      const updated: WorkLog[] = logs.map((l) =>
        l.id === id || l.verification_token === id
          ? {
              ...l,
              verification_status: newStatus,
              status: nextShortStatus,
            }
          : l
      );
      setLogs(updated);
      saveStoredLogs(updated);
      const changed = updated.filter((l) => l.id === id || l.verification_token === id);
      recordLocalReplicaEvent('ATTENDANCE_ACTION', { attendanceId: id, action, newStatus }, activeAccount?.phoneNumber, userRole, {
        logs: changed,
      }).catch(() => {});
      if (action === 'acknowledge') {
        triggerEnvironmentCelebration('verification');
      }
      triggerToast(`Offline saved: ${action === 'acknowledge' ? 'Attendance acknowledged' : 'Attendance disputed'} (will sync online)`);
    }
  };

  const handleToggleRetentionHold = async (siteKey: string, contractorName: string, held: boolean) => {
    const optimistic: RetentionHoldRecord = {
      siteKey,
      contractorName,
      held,
      updatedAt: new Date().toISOString(),
      updatedByRole: userRole,
    };
    try {
      await obtainAuthSession(userRole);
      const res = await fetchWithAuth('/api/compliance/holds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
        body: JSON.stringify({ siteKey, contractorName, held }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.holds)) {
          setRetentionHolds(data.holds);
          saveStoredRetentionHolds(data.holds);
          triggerToast(held ? `Retention hold placed for ${contractorName}` : `Retention hold released for ${contractorName}`);
          return;
        }
      }
    } catch {}
    const next = [optimistic, ...retentionHolds.filter((h) => h.siteKey !== siteKey)];
    setRetentionHolds(next);
    saveStoredRetentionHolds(next);
    recordLocalReplicaEvent('RETENTION_HOLD', { siteKey, contractorName, held }, activeAccount?.phoneNumber, userRole, { holds: next }).catch(() => {});
    triggerToast(held ? `Retention hold placed for ${contractorName}` : `Retention hold released for ${contractorName}`);
  };

  const handleBulkAcknowledgeSite = async (attendanceIds: string[], siteName: string) => {
    try {
      await obtainAuthSession(userRole);
      const res = await fetchWithAuth('/api/compliance/bulk-acknowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
        body: JSON.stringify({ attendanceIds }),
      });
      if (res.ok) {
        triggerEnvironmentCelebration('inspection');
        triggerToast(`Confirmed ${attendanceIds.length} clean muster slips at ${siteName}`);
        await fetchLogs();
        return;
      }
    } catch {}
    const idSet = new Set(attendanceIds);
    const updated = logs.map((l) =>
      idSet.has(l.id)
        ? { ...l, verification_status: 'attendance_acknowledged' as const, status: 'verified' as const, estoppel_active: true }
        : l
    );
    setLogs(updated);
    saveStoredLogs(updated);
    recordLocalReplicaEvent('BULK_ACKNOWLEDGE', { siteName, count: attendanceIds.length }, activeAccount?.phoneNumber, userRole, { logs: updated }).catch(() => {});
    triggerEnvironmentCelebration('inspection');
    triggerToast(`Confirmed ${attendanceIds.length} clean muster slips at ${siteName}`);
  };

  const handleCreateSiteOffer = async (offerData: {
    workerPhone: string;
    workerName: string;
    trade: string;
    employerName: string;
    projectSite: string;
    offeredDailyWage: number;
    durationDays: number;
    startDate: string;
  }) => {
    try {
      await obtainAuthSession(userRole);
      const res = await fetchWithAuth('/api/recruitment/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
        body: JSON.stringify(offerData),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.offers)) {
          setSiteOffers(data.offers);
          saveStoredSiteOffers(data.offers);
          triggerToast(`✓ Deployment offer sent to ${offerData.workerName} (₹${offerData.offeredDailyWage}/day)`);
          return;
        }
      }
    } catch {}
    const fallbackOffer: SiteDeploymentOffer = {
      id: `OFFER-2026-${Math.floor(100 + Math.random() * 900)}`,
      ...offerData,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    const next = [fallbackOffer, ...siteOffers];
    setSiteOffers(next);
    saveStoredSiteOffers(next);
    recordLocalReplicaEvent('OFFER_CREATED', { offerId: fallbackOffer.id, workerPhone: fallbackOffer.workerPhone }, activeAccount?.phoneNumber, userRole, { offers: [fallbackOffer] }).catch(() => {});
    triggerToast(`✓ Deployment offer saved for ${offerData.workerName}`);
  };

  const handleRespondSiteOffer = async (offerId: string, status: 'accepted' | 'declined') => {
    try {
      const res = await fetchWithAuth(`/api/recruitment/offers/${offerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.offers)) {
          setSiteOffers(data.offers);
          saveStoredSiteOffers(data.offers);
          triggerToast(status === 'accepted' ? '✓ Site deployment offer accepted' : 'Offer declined');
          return;
        }
      }
    } catch {}
    const next = siteOffers.map((o) => (o.id === offerId ? { ...o, status } : o));
    setSiteOffers(next);
    saveStoredSiteOffers(next);
    recordLocalReplicaEvent('OFFER_RESPONDED', { offerId, status }, activeAccount?.phoneNumber, userRole, { offers: next.filter((o) => o.id === offerId) }).catch(() => {});
    triggerToast(status === 'accepted' ? '✓ Site deployment offer accepted' : 'Offer declined');
  };

  const handleLogCreated = (newLog: WorkLog) => {
    setLogs((prev) => [newLog, ...prev]);
    triggerEnvironmentCelebration('verification');
    triggerToast(`New attendance slip #${newLog.verification_token} issued to ${newLog.phone_number}.`);
  };

  const handleQuickCheckIn = () => {
    setActiveTab('attendance');
  };

  // Derive unique workers (combining registered labourers & attendance logs)
  const uniqueWorkers = useMemo(() => {
    const set = new Set<string>();
    workersRegistry.forEach((l) => {
      if (l.phoneNumber) set.add(l.phoneNumber);
    });
    logs.forEach((log) => {
      if (log.phone_number) {
        set.add(log.phone_number);
      }
    });
    return Array.from(set).sort();
  }, [logs, workersRegistry]);

  // Active shift for currently selected worker
  const activeShiftLog = useMemo(() => {
    if (selectedWorker === 'All Workers') return null;
    return getActiveShiftForWorker(selectedWorker, logs);
  }, [selectedWorker, logs]);

  // Filter logs for selected worker
  const filteredLogs = useMemo(() => {
    if (selectedWorker === 'All Workers') {
      return logs;
    }
    return logs.filter((l) => l.phone_number === selectedWorker);
  }, [logs, selectedWorker]);


  const activeLaborersCount = uniqueWorkers.length;
  // Unique workdays (not raw count of multiple punch pins on same day)
  const totalManDays = useMemo(() => {
    return new Set(filteredLogs.map((l) => (l.date || l.created_at || '').slice(0, 10))).size;
  }, [filteredLogs]);

  // Outstanding / earned wages based on actual wage earned
  const securedCapital = useMemo(() => {
    return filteredLogs.reduce(
      (acc, curr) => acc + (Number(curr.actual_wage_earned ?? curr.estimated_wage) || 600),
      0
    );
  }, [filteredLogs]);

  return (
    <div className="min-h-screen relative font-sans flex flex-col selection:bg-[#E8C547] selection:text-[#19231F]">
      {/* 2D Artistic Landscape with Craig Reynolds Flying Bird Flock Boids */}
      <BoidsCanvas opacity={0.96} flockSize={38} />

      {/* Telegram-Style Dispatch Notification Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 right-4 z-50 max-w-sm telegram-card telegram-enter px-4 py-3 text-[#19231F] flex items-center gap-3 no-print"
        >
          <Illustration name="messenger-bird" className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <div className="micro-label text-[#526057] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#1B4332] inline-block" />
              <span>FIELD TELEGRAM DISPATCH</span>
            </div>
            <div className="text-xs sm:text-sm font-bold text-[#19231F] leading-snug mt-0.5">
              {toastMessage}
            </div>
          </div>
        </div>
      )}

      {/* Main Container */}
      <div className="relative z-10 max-w-7xl mx-auto w-full px-3 sm:px-6 lg:px-8 py-4 sm:py-5 flex-1 flex flex-col">
        {/* Real-time Network & Background Sync Status Ribbon */}
        <NetworkSyncRibbon
          userRole={userRole}
          onSyncCompleted={fetchLogs}
          onOpenMeshModal={() => setIsMeshModalOpen(true)}
        />

        {/* Authoritative Civic Muster Command Header */}
        <Header
          onOpenRegisterLabour={() => setIsRegisterModalOpen(true)}
          onRefresh={handleRefresh}
          onOpenTutorial={handleOpenTutorial}
          onPrintPassbook={() => {
            setActiveTab('worker');
            setTimeout(() => window.print(), 300);
          }}
          userRole={userRole}
          onSwitchRole={handleRequestRoleSwitch}
          onOpenInstallModal={() => setIsInstallModalOpen(true)}
          isAppInstalled={isInstalled}
          activeShiftWorker={activeShiftLog ? selectedWorker : null}
          activeAccount={activeAccount}
          isAdminUnlocked={isAdminUnlocked}
          onOpenSignIn={() => setIsSignInModalOpen(true)}
          onOpenAdminLock={() => setIsAdminLockOpen(true)}
        />

        {/* Civic Muster Roll Summary Cards */}
        <MetricsOverview
          activeLaborers={selectedWorker === 'All Workers' ? activeLaborersCount : 1}
          totalDays={totalManDays}
          totalCapital={securedCapital}
        />

        {/* Color-Coded Bureaucratic Section Navigation */}
        <nav aria-label="Primary Workspace Sections" className="flex items-center gap-2 overflow-x-auto pb-3 mb-6 scrollbar-thin">
          <button
            type="button"
            onClick={() => setActiveTab('attendance')}
            className={`nav-tab-btn px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer rounded-xl border-2 border-[#232B28] ${
              activeTab === 'attendance'
                ? 'bg-[#1B4332] text-[#FFFFFF] shadow-[3px_3px_0px_#232B28]'
                : 'bg-[#FFFDF8] text-[#19231F] shadow-[2px_2px_0px_#232B28]'
            }`}
          >
            <CheckSquare className={`w-4 h-4 ${activeTab === 'attendance' ? 'text-[#D9E6A5]' : 'text-[#1B4332]'}`} />
            <span>1. {t.tabMarkAttendance}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('worker')}
            className={`nav-tab-btn px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer rounded-xl border-2 border-[#232B28] ${
              activeTab === 'worker'
                ? 'bg-[#826020] text-[#FFFFFF] shadow-[3px_3px_0px_#232B28]'
                : 'bg-[#FFFDF8] text-[#19231F] shadow-[2px_2px_0px_#232B28]'
            }`}
          >
            <UserCheck className={`w-4 h-4 ${activeTab === 'worker' ? 'text-[#E8C547]' : 'text-[#826020]'}`} />
            <span>2. {t.tabWorkerPassbook}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('register')}
            className={`nav-tab-btn px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer rounded-xl border-2 border-[#232B28] ${
              activeTab === 'register'
                ? 'bg-[#1E7587] text-[#FFFFFF] shadow-[3px_3px_0px_#232B28]'
                : 'bg-[#FFFDF8] text-[#19231F] shadow-[2px_2px_0px_#232B28]'
            }`}
          >
            <ListFilter className={`w-4 h-4 ${activeTab === 'register' ? 'text-[#D9E6A5]' : 'text-[#1E7587]'}`} />
            <span>3. {t.tabAttendanceList}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`nav-tab-btn px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer rounded-xl border-2 border-[#232B28] ${
              activeTab === 'map'
                ? 'bg-[#172B63] text-[#FFFFFF] shadow-[3px_3px_0px_#232B28]'
                : 'bg-[#FFFDF8] text-[#19231F] shadow-[2px_2px_0px_#232B28]'
            }`}
          >
            <Map className={`w-4 h-4 ${activeTab === 'map' ? 'text-[#E8C547]' : 'text-[#172B63]'}`} />
            <span>4. {t.tabWorkMap}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('compliance')}
            className={`nav-tab-btn px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer rounded-xl border-2 border-[#232B28] ${
              activeTab === 'compliance'
                ? 'bg-[#232B28] text-[#FFFDF8] shadow-[3px_3px_0px_#232B28]'
                : 'bg-[#FFFDF8] text-[#19231F] shadow-[2px_2px_0px_#232B28]'
            }`}
          >
            <Building2 className={`w-4 h-4 ${activeTab === 'compliance' ? 'text-[#E8C547]' : 'text-[#232B28]'}`} />
            <span>5. {t.tabComplianceConsole}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('talent')}
            className={`nav-tab-btn px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer rounded-xl border-2 border-[#232B28] ${
              activeTab === 'talent'
                ? 'bg-[#E8638B] text-[#19231F] shadow-[3px_3px_0px_#232B28]'
                : 'bg-[#FFFDF8] text-[#19231F] shadow-[2px_2px_0px_#232B28]'
            }`}
          >
            <Award className={`w-4 h-4 ${activeTab === 'talent' ? 'text-[#19231F]' : 'text-[#E8638B]'}`} />
            <span>6. {t.tabTalentBench}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`nav-tab-btn px-3.5 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer rounded-xl border-2 border-[#232B28] ${
              activeTab === 'all'
                ? 'bg-[#526057] text-[#FFFFFF] shadow-[3px_3px_0px_#232B28]'
                : 'bg-[#FFFDF8] text-[#19231F] shadow-[2px_2px_0px_#232B28]'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>{t.tabAllInOne}</span>
          </button>
        </nav>

        {/* Layout: Sidebar + Main Content */}
        <div className="flex flex-col lg:flex-row gap-6 items-start flex-1">
          {/* Controls Sidebar */}
          <Sidebar
            workers={uniqueWorkers}
            selectedWorker={selectedWorker}
            onSelectWorker={(worker) => {
              setSelectedWorker(worker);
              if (worker !== 'All Workers' && activeTab === 'all') {
                setActiveTab('worker');
              }
            }}
            onOpenRegisterLabour={() => setIsRegisterModalOpen(true)}
            onQuickCheckIn={handleQuickCheckIn}
            onResetData={handleResetData}
            onOpenTutorial={handleOpenTutorial}
            onOpenInstallModal={() => setIsInstallModalOpen(true)}
            isAppInstalled={isInstalled}
          />

          {/* Main Workspace Section based on Active Tab */}
          <main className="flex-1 w-full min-w-0">
            <div key={activeTab} className="section-enter space-y-6">
              {/* 1. Mark Attendance Section */}
              {(activeTab === 'all' || activeTab === 'attendance') && (
                <FieldTelegraphStation
                  onLogReceived={handleLogCreated}
                  onRefreshLedger={fetchLogs}
                  onOpenReceipt={(log) => setSelectedReceiptLog(log)}
                  selectedWorker={selectedWorker}
                  workers={uniqueWorkers}
                  userRole={userRole}
                  onOpenLabourRegistration={() => setIsRegisterModalOpen(true)}
                  activeShiftLog={activeShiftLog}
                  externalPinnedLocation={selectedMapPin}
                  onOpenFullMap={() => setActiveTab('map')}
                  onCheckOutShift={(checkedOutLog) => {
                    setLogs((prev) => prev.map((l) => (l.id === checkedOutLog.id ? checkedOutLog : l)));
                    setSelectedReceiptLog(checkedOutLog);
                    triggerEnvironmentCelebration('milestone');
                    triggerToast(`Shift completed! ${checkedOutLog.hours_worked}h recorded. Wage sealed.`);
                  }}
                />
              )}

              {/* 4. Fluid 3D GIS Map & Live Routing Workspace (surfaced high for instant visibility) */}
              {(activeTab === 'all' || activeTab === 'map') && (
                <LiveMap
                  logs={filteredLogs}
                  selectedWorker={selectedWorker}
                  userRole={userRole}
                  onOpenReceipt={(log) => setSelectedReceiptLog(log)}
                  onAttendanceAction={handleAttendanceAction}
                  onUseLocationForAttendance={(pin) => {
                    setSelectedMapPin(pin);
                    setActiveTab('attendance');
                    triggerToast(`Pinned "${pin.locationName.split(',')[0]}" for attendance check-in`);
                  }}
                />
              )}

              {/* 2. Worker Passbook Section */}
              {(activeTab === 'all' || activeTab === 'worker') && (
                <WorkerProfile
                  selectedWorker={selectedWorker}
                  workerLogs={filteredLogs}
                  allLogs={logs}
                  workers={workersRegistry}
                  offers={siteOffers}
                  onRespondOffer={handleRespondSiteOffer}
                  onOpenReceipt={(log) => setSelectedReceiptLog(log)}
                  onSelectWorker={setSelectedWorker}
                  onOpenRegisterLabour={() => setIsRegisterModalOpen(true)}
                />
              )}

              {/* 3. Daily Attendance Register Table */}
              {(activeTab === 'all' || activeTab === 'register') && (
                <LedgerTable
                  logs={filteredLogs}
                  onOpenReceipt={(log) => setSelectedReceiptLog(log)}
                  userRole={userRole}
                  onAttendanceAction={handleAttendanceAction}
                  onMarkAttendance={() => setActiveTab('attendance')}
                />
              )}

              {/* 5. Pivot 1: Enterprise EPC & Principal Employer Compliance Console */}
              {(activeTab === 'all' || activeTab === 'compliance') && (
                <EnterpriseComplianceConsole
                  logs={logs}
                  workers={workersRegistry}
                  holds={retentionHolds}
                  userRole={userRole}
                  onSwitchRole={handleRequestRoleSwitch}
                  onToggleRetentionHold={handleToggleRetentionHold}
                  onBulkAcknowledgeSite={handleBulkAcknowledgeSite}
                  onAttendanceAction={handleAttendanceAction}
                  onOpenReceipt={(log) => setSelectedReceiptLog(log)}
                />
              )}

              {/* 6. Pivot 3: Verified Workforce Bench & Skill/Credit Credentials */}
              {(activeTab === 'all' || activeTab === 'talent') && (
                <WorkforceTalentBench
                  logs={logs}
                  workers={workersRegistry}
                  offers={siteOffers}
                  userRole={userRole}
                  onSwitchRole={handleRequestRoleSwitch}
                  onCreateOffer={handleCreateSiteOffer}
                  onRespondOffer={handleRespondSiteOffer}
                  onSelectWorkerPassbook={(phone) => {
                    setSelectedWorker(phone);
                    setActiveTab('worker');
                  }}
                />
              )}
            </div>
          </main>
        </div>

        {/* Official Civic Footer */}
        <footer className="mt-12 py-3.5 px-4 sm:px-5 bg-[#F4EDE0] border-2 border-[#232B28] rounded-xl shadow-[3px_3px_0px_#232B28] text-center text-xs sm:text-sm doc-ref-num font-bold text-[#19231F] flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            <strong>{t.footerActTitle}</strong>
          </div>
          <div className="text-[#1B4332] font-bold">
            {t.footerNodeNote}
          </div>
        </footer>
      </div>

      {/* Floating Quick Field Guide Launcher in bottom-right corner */}
      <div className="fixed bottom-20 sm:bottom-4 right-4 z-40 flex items-center gap-2 no-print">
        <button
          type="button"
          onClick={() => handleOpenTutorial('worker')}
          className="civic-btn-primary px-3 sm:px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          title="Open Worker Walkthrough"
        >
          <HardHat className="w-4 h-4 text-[#E8C547]" />
          <span>{language === 'hi' ? 'मजदूर गाइड' : 
                 language === 'kn' ? 'ಕಾರ್ಮಿಕ ಗೈಡ್' : 
                 language === 'te' ? 'కార్మిక గైడ్' : 
                 language === 'ta' ? 'தொழிலாளர்' : 
                 language === 'ml' ? 'തൊഴിലാളി' : 
                 'Worker Guide'}</span>
        </button>
        <button
          type="button"
          onClick={() => handleOpenTutorial('admin')}
          className="civic-btn-brass px-3 sm:px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          title="Open Admin & Supervisor Walkthrough"
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>{language === 'hi' ? 'ठेकेदार गाइड' : 
                 language === 'kn' ? 'ಮೇಲ್ವಿಚಾರಕ' : 
                 language === 'te' ? 'సూపర్‌వైజర్' : 
                 language === 'ta' ? 'மேற்பார்வையாளர்' : 
                 language === 'ml' ? 'സൂപ്പർവൈസർ' : 
                 'Admin Guide'}</span>
        </button>
      </div>

      {/* Mobile Floating Native Android APK Download Banner */}
      {!isNativeApp && (
        <div className="fixed bottom-3 left-3 right-3 sm:left-4 sm:right-auto sm:bottom-4 z-40 max-w-sm bg-[#1B4332] text-[#FFFFFF] p-3 rounded-xl border-2 border-[#232B28] shadow-[4px_4px_0px_#232B28] flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E8C547] text-[#19231F] flex items-center justify-center font-black shrink-0 border-2 border-[#232B28]">
              <Smartphone className="w-5 h-5 text-[#19231F]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black tracking-wide truncate text-[#FFFFFF]">
                {language === 'hi' ? 'Android APK डाउनलोड करें' : 'Download Native Android APK'}
              </div>
              <div className="text-[11px] text-[#D9E6A5] font-bold truncate">
                {language === 'hi' ? 'असली एंड्रॉयड ऐप (.apk)' : 'Standalone .apk • Offline ready'}
              </div>
            </div>
          </div>
          <a
            href="/download/shramik-sakshi.apk"
            download="shramik-sakshi.apk"
            className="min-h-[44px] inline-flex items-center px-3.5 py-2 bg-[#E8C547] hover:bg-[#FFFDF8] text-[#19231F] text-xs font-black rounded-xl border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28] shrink-0 cursor-pointer transition-colors no-underline"
          >
            {language === 'hi' ? 'डाउनलोड APK' : 'Get APK'}
          </a>
        </div>
      )}

      {/* Modals */}
      <DigitalReceiptModal
        log={selectedReceiptLog}
        onClose={() => setSelectedReceiptLog(null)}
        allLogs={logs}
      />

      <LabourRegistrationModal
        isOpen={isRegisterModalOpen}
        onClose={() => setIsRegisterModalOpen(false)}
        onWorkerRegistered={(worker) => {
          setWorkersRegistry(getStoredLabourers());
          setActiveAccount(getActiveSignedInAccount());
          setSelectedWorker(worker.phoneNumber);
          setActiveTab('attendance');
          triggerEnvironmentCelebration('milestone');
          triggerToast(`Labour ${worker.name} registered & signed in! Card ${worker.id} saved.`);
          fetchLogs();
          fetchEnterpriseState();
        }}
        defaultPhone={selectedWorker !== 'All Workers' ? selectedWorker : ''}
      />

      <SignInModal
        isOpen={isSignInModalOpen}
        onClose={() => setIsSignInModalOpen(false)}
        workers={workersRegistry}
        activeAccount={activeAccount}
        onSignedIn={(account) => {
          setActiveAccount(account);
          setSelectedWorker(account.phoneNumber);
          triggerEnvironmentCelebration('verification');
          triggerToast(`✓ Signed in as ${account.name} (${account.offlineSignedIn ? 'Offline Local Mode' : 'Mesh Synced'})`);
        }}
        onSignOut={() => {
          saveActiveSignedInAccount(null);
          setActiveAccount(null);
          setSelectedWorker('All Workers');
          if (userRole === 'administrator') {
            setIsAdminUnlocked(false);
            clearAuthSession();
            setUserRole('worker');
          }
          triggerToast('Signed out from device account.');
        }}
        onOpenRegisterLabour={() => setIsRegisterModalOpen(true)}
        onRequestAdminLock={() => setIsAdminLockOpen(true)}
      />

      <AdminLockModal
        isOpen={isAdminLockOpen}
        isAdminUnlocked={isAdminUnlocked}
        onClose={() => setIsAdminLockOpen(false)}
        onUnlocked={(offlineMode) => {
          setIsAdminUnlocked(true);
          setUserRole('administrator');
          setActiveAccount(getActiveSignedInAccount());
          triggerEnvironmentCelebration('inspection');
          triggerToast(`Switched completely to Admin Mode (${offlineMode ? 'Offline Verified' : 'Live Verified'}).`);
        }}
        onLockAdmin={() => {
          setIsAdminUnlocked(false);
          setUserRole('worker');
          triggerToast('Admin Mode locked. Returned to Worker view.');
        }}
      />

      <MeshReplicaModal
        isOpen={isMeshModalOpen}
        onClose={() => setIsMeshModalOpen(false)}
        userRole={userRole}
        onConverged={(snap) => {
          applyConvergedSnapshot(snap);
          triggerToast(`✓ Converged ${snap.events.length} events across connected peer devices.`);
        }}
      />

      <TutorialModal
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
        initialRole={tutorialRole}
        onNavigateTab={(tab) => {
          setActiveTab(tab);
          triggerToast(`✓ Switched to ${tab} view`);
        }}
        onOpenRegisterLabour={() => setIsRegisterModalOpen(true)}
      />

      <AndroidInstallModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        canInstall={canInstall}
        isInstalled={isInstalled}
        isAndroid={isAndroid}
        isNativeApp={isNativeApp}
        onTriggerInstall={promptInstall}
      />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <FirebaseProvider>
          <AppContent />
        </FirebaseProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
};

export default App;
