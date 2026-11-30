import React, { useState } from 'react';
import { X, Lock, Unlock, ShieldCheck, AlertCircle, Eye, EyeOff, WifiOff, CheckCircle2 } from 'lucide-react';
import { requestAdminUnlockSession, clearAuthSession, obtainAuthSession } from '../services/auth';
import { recordLocalReplicaEvent } from '../services/replicaEngine';
import { getActiveSignedInAccount, saveActiveSignedInAccount } from '../services/offlineAuth';

interface AdminLockModalProps {
  isOpen: boolean;
  isAdminUnlocked: boolean;
  onClose: () => void;
  onUnlocked: (offlineMode: boolean) => void;
  onLockAdmin: () => void;
}

export const AdminLockModal: React.FC<AdminLockModalProps> = ({
  isOpen,
  isAdminUnlocked,
  onClose,
  onUnlocked,
  onLockAdmin,
}) => {
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!passcode.trim()) {
      setErrorMsg('Please enter the Admin Access Password.');
      return;
    }

    setIsVerifying(true);
    try {
      const result = await requestAdminUnlockSession(passcode.trim());
      const existingAcc = getActiveSignedInAccount();
      saveActiveSignedInAccount({
        uid: result.user.uid,
        name: existingAcc?.name || result.user.name || 'Chief Labor Inspector',
        phoneNumber: existingAcc?.phoneNumber || result.user.phoneNumber || '+919811122233',
        role: 'worker', // Stored base profile remains non-escalated; memory session holds administrator
        signedInAt: new Date().toISOString(),
        offlineSignedIn: result.offlineMode,
        syncState: result.offlineMode ? 'pending_upload' : 'synced',
        originNodeId: existingAcc?.originNodeId || 'NODE-ADMIN',
      });

      await recordLocalReplicaEvent(
        'ADMIN_UNLOCKED',
        { unlockedOffline: result.offlineMode },
        result.user.phoneNumber || '+919811122233',
        'administrator'
      ).catch(() => {});

      setPasscode('');
      onUnlocked(result.offlineMode);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Incorrect Admin access password.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleLockDown = async () => {
    clearAuthSession();
    try {
      await obtainAuthSession('worker');
    } catch {}
    onLockAdmin();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-lock-title"
      className="fixed inset-0 z-50 bg-[#19231F]/80 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="dossier-card w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="roof-scallops-gold" />

        <div className="p-5 bg-[#F4EDE0] border-b-2 border-[#232B28] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#172B63] text-[#FFFDF8] border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28] flex items-center justify-center shrink-0">
              {isAdminUnlocked ? (
                <Unlock className="w-5 h-5 text-[#E8C547]" />
              ) : (
                <Lock className="w-5 h-5 text-[#E8C547]" />
              )}
            </div>
            <div>
              <span className="micro-label text-[#172B63] block">
                STATUTORY INSPECTOR CLEARANCE
              </span>
              <h2 id="admin-lock-title" className="font-display text-lg font-black text-[#19231F]">
                {isAdminUnlocked ? 'Admin Mode Active (अधिकारी मोड चालू)' : 'Admin Password Lock (अधिकारी लॉक)'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border-2 border-[#232B28] bg-[#FFFDF8] hover:bg-[#FCE5DF] text-[#19231F] cursor-pointer shadow-[2px_2px_0px_#232B28]"
            aria-label="Close Admin Lock Dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 bg-[#FFFDF8] space-y-4">
          {isAdminUnlocked ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-[#E8F5E9] border-2 border-[#1B4332] rounded-xl flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#1B4332] shrink-0 mt-0.5" />
                <div className="text-xs text-[#19231F] font-semibold leading-relaxed">
                  Full Inspector &amp; Administrator Mode is currently active on this device. All retention holds, dispute adjudications, bulk acknowledgements, and ledger resets are enabled.
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleLockDown}
                  className="civic-btn-danger flex-1 px-4 py-2.5 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>Lock Admin &amp; Return to Worker Mode</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="civic-btn-secondary px-4 py-2.5 text-xs font-bold cursor-pointer"
                >
                  Stay Admin
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="telegram-card p-3 text-xs font-medium text-[#19231F] leading-relaxed">
                Enter the Inspector passcode to switch the entire workspace, compliance console, and node permissions into <strong>Admin Mode</strong>. Works both online and offline.
              </div>

              {isOffline && (
                <div className="p-2.5 rounded-xl bg-[#FFF9C4] border-2 border-[#826020] flex items-center gap-2 text-xs font-bold text-[#826020]">
                  <WifiOff className="w-4 h-4 shrink-0" />
                  <span>Offline verification enabled via cryptographic PBKDF2-SHA256 digest.</span>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 bg-[#FCE5DF] border-2 border-[#CB382D] rounded-xl text-xs font-bold text-[#CB382D] flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label htmlFor="admin-passcode-input" className="block text-xs font-bold text-[#19231F] mb-1.5">
                  Inspector Access Passcode *
                </label>
                <div className="relative flex items-center">
                  <input
                    id="admin-passcode-input"
                    type={showPasscode ? 'text' : 'password'}
                    autoFocus
                    autoComplete="off"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter Admin passcode"
                    className="w-full min-h-[44px] pl-3.5 pr-12 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl font-mono font-bold text-sm text-[#19231F] shadow-[2px_2px_0px_#232B28]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    className="absolute right-2 p-2 text-[#526057] hover:text-[#19231F] cursor-pointer"
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={isVerifying}
                  className="civic-btn-primary flex-1 px-4 py-2.5 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <ShieldCheck className="w-4 h-4 text-[#E8C547]" />
                  <span>{isVerifying ? 'VERIFYING...' : 'UNLOCK TOTAL ADMIN MODE'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="civic-btn-secondary px-4 py-2.5 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminLockModal;
