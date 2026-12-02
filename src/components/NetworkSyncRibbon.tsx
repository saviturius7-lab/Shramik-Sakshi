import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, Server, Cloud } from 'lucide-react';
import { subscribeToSyncState, drainOfflineSyncQueue, SyncState, getPendingOfflineRegistrations } from '../services/storage';
import { syncWalDeltaBatch, getPendingWalRecords } from '../services/offlineWal';
import { convergeWithMesh, MeshConnectionState, subscribeToMeshState } from '../services/replicaSyncClient';
import { useFirebaseOptional } from '../context/FirebaseContext';
import { UserRole } from '../types';
import { Illustration } from './illustrations/Illustration';

interface NetworkSyncRibbonProps {
  userRole?: string;
  onSyncCompleted?: () => void;
  onOpenMeshModal?: () => void;
}

export const NetworkSyncRibbon: React.FC<NetworkSyncRibbonProps> = ({ 
  userRole = 'worker',
  onSyncCompleted,
  onOpenMeshModal,
}) => {
  const firebase = useFirebaseOptional();
  const [syncState, setSyncState] = useState<SyncState>({
    status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
    pendingCount: 0,
  });
  const [meshState, setMeshState] = useState<MeshConnectionState | null>(null);
  const [walPendingCount, setWalPendingCount] = useState<number>(0);
  const [regPendingCount, setRegPendingCount] = useState<number>(0);
  const [isDraining, setIsDraining] = useState(false);

  const refreshWalCount = async () => {
    try {
      const records = await getPendingWalRecords();
      setWalPendingCount(records.length);
    } catch {
      setWalPendingCount(0);
    }
    try {
      const regs = getPendingOfflineRegistrations();
      setRegPendingCount(regs.length);
    } catch {
      setRegPendingCount(0);
    }
  };

  useEffect(() => {
    const unsubscribe = subscribeToSyncState((state) => {
      setSyncState(state);
    });
    const unsubMesh = subscribeToMeshState((mState) => {
      setMeshState(mState);
    });
    refreshWalCount();

    const interval = setInterval(() => {
      refreshWalCount();
    }, 10000);

    return () => {
      unsubscribe();
      unsubMesh();
      clearInterval(interval);
    };
  }, []);

  const handleManualSync = async () => {
    setIsDraining(true);
    const walResult = await syncWalDeltaBatch();
    const queueResult = await drainOfflineSyncQueue(userRole);
    const meshSnap = await convergeWithMesh((userRole as UserRole) || 'worker');
    const cloudWrites = firebase?.firebaseUser ? await firebase.pushCloudNow() : 0;
    await refreshWalCount();
    setIsDraining(false);

    if ((walResult.synced > 0 || queueResult.syncedCount > 0 || meshSnap || cloudWrites > 0) && onSyncCompleted) {
      onSyncCompleted();
    }
  };

  const { status, pendingCount, lastSyncedAt } = syncState;
  const totalPending = Math.max(pendingCount, regPendingCount) + walPendingCount + (meshState?.pendingEvents || 0);

  return (
    <div className="w-full mb-4 no-print">
      {/* 1. Offline Mode Notice (Telegram Dispatch Surface) */}
      {status === 'offline' && (
        <div className="telegram-card p-3 sm:p-3.5 flex flex-col sm:flex-row items-center justify-between gap-2.5 telegram-enter">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#E8C547] border-2 border-[#232B28] flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#232B28]">
              <WifiOff className="w-5 h-5 text-[#19231F]" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-black text-[#19231F] flex items-center gap-2 flex-wrap">
                <span>OFFLINE REPLICA NODE ACTIVE — FULL TRUE LOG ON THIS DEVICE</span>
                {totalPending > 0 && (
                  <span className="bg-[#826020] text-[#FFFFFF] px-2 py-0.5 text-xs font-bold rounded-lg border border-[#232B28]">
                    {totalPending} Record{totalPending > 1 ? 's' : ''} Queued for Mesh Share
                  </span>
                )}
              </div>
              <p className="text-xs text-[#526057] font-medium mt-0.5">
                Offline sign-ins, worker registrations, and punches are stored safely on this device and share across every connected app once online.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {onOpenMeshModal && (
              <button
                type="button"
                onClick={onOpenMeshModal}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border-2 border-[#232B28] bg-[#FFFDF8] hover:bg-[#D9E6A5] text-xs font-bold text-[#19231F] flex items-center gap-1.5 cursor-pointer"
              >
                <Server className="w-3.5 h-3.5 text-[#1E7587]" />
                <span>Peer Replica ({meshState?.totalEvents || 0})</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isDraining}
              className="comic-btn-cream px-3.5 py-2 text-xs font-bold shrink-0 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Try converging saved records now"
            >
              <RefreshCw className={`w-4 h-4 text-[#1E7587] ${isDraining ? 'animate-spin' : ''}`} />
              <span>{isDraining ? 'Converging...' : 'Retry Sync'}</span>
            </button>
          </div>
        </div>
      )}

      {/* 2. Actively Syncing State with Messenger Bird SVG Loading Indicator */}
      {status === 'syncing' && (
        <div className="telegram-card p-3 flex items-center justify-between gap-2 telegram-enter">
          <div className="flex items-center gap-3">
            <Illustration name="messenger-bird" animated className="w-10 h-10 shrink-0" />
            <div>
              <span className="micro-label text-[#172B63] block">CONVERGING PEER CLOUD</span>
              <span className="text-xs sm:text-sm font-bold text-[#19231F]">
                Sharing {totalPending} offline event{totalPending > 1 ? 's' : ''} across mesh devices...
              </span>
            </div>
          </div>
          <span className="doc-ref-num font-bold text-[#1E7587]">
            SYNCING...
          </span>
        </div>
      )}

      {/* 3. Synced Success or Normal Connected Bar */}
      {(status === 'synced' || status === 'online') && (
        <div className="bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl px-4 py-2 shadow-[2px_2px_0px_#232B28] flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#19231F]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`w-2.5 h-2.5 rounded-full border border-[#232B28] shrink-0 ${meshState?.wsConnected || firebase?.firebaseUser ? 'bg-[#1B4332] animate-pulse' : 'bg-[#1E7587]'}`} />
            <span className="font-bold text-[#19231F] tracking-wide flex items-center gap-2 flex-wrap">
              <span>
                {firebase?.firebaseUser
                  ? 'Cloud Firestore + Mesh Connected'
                  : meshState?.wsConnected
                  ? 'Real-Time Mesh Connected'
                  : 'Registry Connected'}
              </span>
              <span className="bg-[#1B4332] text-[#FFFFFF] micro-label px-2 py-0.5 rounded">
                ALL APPS IN SYNC &bull; {meshState?.totalEvents || 0} TRUE-LOG EVENTS
              </span>
              {firebase?.firebaseUser && (
                <span className="bg-[#172B63] text-[#FFFDF8] micro-label px-2 py-0.5 rounded">
                  CLOUD DB: {firebase.cloudStats.cloudDocsSynced} DOCS
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {firebase && !firebase.firebaseUser && (
              <button
                type="button"
                disabled={firebase.isSigningIn}
                onClick={() => firebase.signInWithGoogle((userRole as UserRole) || 'worker')}
                className="min-h-[36px] bg-[#172B63] hover:bg-[#1B4332] text-[#FFFFFF] border-2 border-[#232B28] px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                title="Connect Google Account for shared Cloud Firestore Web + Android APK sync"
              >
                <Cloud className="w-3.5 h-3.5 text-[#E8C547]" />
                <span>{firebase.isSigningIn ? 'Connecting...' : 'Connect Cloud DB'}</span>
              </button>
            )}
            {onOpenMeshModal && (
              <button
                type="button"
                onClick={onOpenMeshModal}
                className="min-h-[36px] bg-[#F4EDE0] hover:bg-[#D9E6A5] text-[#19231F] border-2 border-[#232B28] px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                title="Inspect Cloud Firestore & peer replica true event log"
              >
                <Server className="w-3.5 h-3.5 text-[#1E7587]" />
                <span>
                  Cloud Node ({meshState?.connectedPeers || 1} Peer{(meshState?.connectedPeers || 1) > 1 ? 's' : ''})
                </span>
              </button>
            )}
            {totalPending > 0 && (
              <button
                type="button"
                onClick={handleManualSync}
                disabled={isDraining}
                className="min-h-[36px] bg-[#D9E6A5] text-[#19231F] border-2 border-[#232B28] px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer hover:bg-[#E8C547]"
              >
                Converge {totalPending} Pending Now
              </button>
            )}
            {lastSyncedAt && (
              <span className="doc-ref-num text-[#526057]">
                Last sync: {lastSyncedAt}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

