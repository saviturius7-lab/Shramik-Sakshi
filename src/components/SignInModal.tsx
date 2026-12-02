import React, { useState } from 'react';
import { X, LogIn, LogOut, UserCheck, KeyRound, WifiOff, UserPlus, Lock, AlertCircle, CheckCircle2, Cloud } from 'lucide-react';
import { RegisteredLabour, SignedInAccount } from '../types';
import { useFirebaseOptional } from '../context/FirebaseContext';
import {
  authenticateWorkerLocally,
  saveActiveSignedInAccount,
} from '../services/offlineAuth';
import { getOrCreateDeviceNodeId, recordLocalReplicaEvent } from '../services/replicaEngine';
import { apiUrl } from '../utils/apiBase';
import { saveAuthSession } from '../services/auth';

interface SignInModalProps {
  isOpen: boolean;
  onClose: () => void;
  workers: RegisteredLabour[];
  activeAccount: SignedInAccount | null;
  onSignedIn: (account: SignedInAccount) => void;
  onSignOut: () => void;
  onOpenRegisterLabour: () => void;
  onRequestAdminLock: () => void;
}

export const SignInModal: React.FC<SignInModalProps> = ({
  isOpen,
  onClose,
  workers,
  activeAccount,
  onSignedIn,
  onSignOut,
  onOpenRegisterLabour,
  onRequestAdminLock,
}) => {
  const firebase = useFirebaseOptional();
  const [phoneNumber, setPhoneNumber] = useState(activeAccount?.phoneNumber || '+91');
  const [pinOrAadhaar, setPinOrAadhaar] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

  if (!isOpen) return null;

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanPhone = phoneNumber.startsWith('+')
      ? phoneNumber.replace(/\s+/g, '')
      : `+${phoneNumber.replace(/\D/g, '')}`;

    if (cleanPhone.length < 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number (e.g. +919876543210).');
      return;
    }

    setIsLoading(true);
    try {
      let matchedWorker: RegisteredLabour | undefined;
      let offlineMode = isOffline;

      // 1. Always try server login first if online
      if (!isOffline) {
        try {
          const res = await fetch(apiUrl('/api/auth/login'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phoneNumber: cleanPhone,
              pin: pinOrAadhaar.trim(),
            }),
          });
          if (res.ok) {
            const data = await res.json();
            matchedWorker = data.worker;
            if (data.token && data.user) {
              saveAuthSession(data.token, data.user);
            }
          } else if (res.status === 401 || res.status === 403) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Incorrect Access PIN.');
          }
        } catch (netErr: any) {
          if (netErr?.message?.toLowerCase().includes('pin') || netErr?.message?.toLowerCase().includes('incorrect')) {
            throw netErr;
          }
          offlineMode = true;
        }
      }

      // 2. Fallback to offline local PBKDF2 replica verification when offline or not yet uploaded
      if (!matchedWorker) {
        const localCheck = await authenticateWorkerLocally(workers, cleanPhone, pinOrAadhaar.trim());
        if (!localCheck.success || !localCheck.worker) {
          setErrorMsg(localCheck.error || 'Sign-in failed. Register your account if not enrolled.');
          setIsLoading(false);
          return;
        }
        matchedWorker = localCheck.worker;
      }

      const nowIso = new Date().toISOString();
      const nodeId = getOrCreateDeviceNodeId();
      const signedIn: SignedInAccount = {
        uid: `user-${matchedWorker.phoneNumber}`,
        name: matchedWorker.name,
        phoneNumber: matchedWorker.phoneNumber,
        role: 'worker',
        trade: matchedWorker.trade,
        worksite: matchedWorker.worksite,
        signedInAt: nowIso,
        offlineSignedIn: offlineMode,
        syncState: offlineMode ? 'pending_upload' : 'synced',
        originNodeId: nodeId,
      };

      saveActiveSignedInAccount(signedIn);

      await recordLocalReplicaEvent(
        'SIGN_IN_ATTESTATION',
        {
          workerId: matchedWorker.id,
          name: matchedWorker.name,
          offlineSignedIn: offlineMode,
        },
        matchedWorker.phoneNumber,
        'worker'
      ).catch(() => {});

      setPinOrAadhaar('');
      onSignedIn(signedIn);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to sign in. Please verify mobile number and PIN.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-modal-title"
      className="fixed inset-0 z-50 bg-[#19231F]/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="dossier-card w-full max-w-lg overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150">
        <div className="roof-scallops-pink" />

        <div className="p-5 bg-[#F4EDE0] border-b-2 border-[#232B28] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#1B4332] text-[#FFFDF8] border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28] flex items-center justify-center shrink-0">
              <LogIn className="w-5 h-5 text-[#E8C547]" />
            </div>
            <div>
              <span className="micro-label text-[#1B4332] block">
                OFFLINE + ONLINE ACCOUNT DESK
              </span>
              <h2 id="signin-modal-title" className="font-display text-lg font-black text-[#19231F]">
                Sign In to Shramik Ledger (खाता लॉगिन)
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border-2 border-[#232B28] bg-[#FFFDF8] hover:bg-[#FCE5DF] text-[#19231F] cursor-pointer shadow-[2px_2px_0px_#232B28]"
            aria-label="Close Sign In Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 bg-[#FFFDF8] space-y-4">
          {firebase && (
            <div className="p-3.5 bg-[#F4EDE0] border-2 border-[#232B28] rounded-xl shadow-[2px_2px_0px_#232B28] space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[#1E7587] shrink-0" />
                  <span className="micro-label text-[#172B63]">
                    SHARED CLOUD LEDGER (WEB + ANDROID APP)
                  </span>
                </div>
                {firebase.firebaseUser && (
                  <span className="px-2 py-0.5 rounded bg-[#E8F5E9] border border-[#1B4332] text-[10px] font-bold text-[#1B4332]">
                    CONNECTED • {firebase.cloudStats.cloudDocsSynced} DOCS
                  </span>
                )}
              </div>

              {firebase.firebaseUser ? (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold text-[#19231F] min-w-0 truncate">
                    {firebase.firebaseUser.displayName || 'Google Cloud User'} &bull;{' '}
                    <span className="font-mono text-[#1E7587]">{firebase.firebaseUser.email}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => firebase.signOutGoogle()}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg border-2 border-[#232B28] bg-[#FFFDF8] hover:bg-[#FCE5DF] text-xs font-bold text-[#CB382D] cursor-pointer"
                  >
                    Disconnect Cloud
                  </button>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <p className="text-xs text-[#526057] font-medium leading-snug">
                    Sign in with Google once to bridge Web browsers and native Android APK users via real-time Cloud Firestore.
                  </p>
                  <button
                    type="button"
                    disabled={firebase.isSigningIn || isOffline}
                    onClick={() => firebase.signInWithGoogle('worker')}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl border-2 border-[#232B28] bg-[#172B63] hover:bg-[#1B4332] text-[#FFFFFF] text-xs font-extrabold shrink-0 cursor-pointer shadow-[2px_2px_0px_#232B28] disabled:opacity-50"
                  >
                    {firebase.isSigningIn ? 'Connecting...' : 'Sign in with Google'}
                  </button>
                </div>
              )}

              {firebase.cloudAuthError && (
                <div className="text-[11px] font-bold text-[#CB382D]">
                  {firebase.cloudAuthError}
                </div>
              )}
            </div>
          )}

          {isOffline && (
            <div className="telegram-card p-3 flex items-center gap-2.5 text-xs font-bold text-[#19231F]">
              <WifiOff className="w-4 h-4 text-[#826020] shrink-0" />
              <span>
                Offline Sign-In Ready: Authenticate right now using your locally saved card &amp; PIN. Your sign-in record will sync to all peer devices once back online.
              </span>
            </div>
          )}

          {activeAccount && (
            <div className="p-3.5 bg-[#E8F5E9] border-2 border-[#1B4332] rounded-xl flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#1B4332] shrink-0" />
                <div>
                  <div className="text-xs font-black text-[#19231F]">
                    Signed in as {activeAccount.name}
                  </div>
                  <div className="doc-ref-num text-[#1B4332]">
                    {activeAccount.phoneNumber} &bull; {activeAccount.offlineSignedIn ? 'OFFLINE SESSION' : 'MESH SYNCED'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  onClose();
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border-2 border-[#232B28] bg-[#FFFDF8] hover:bg-[#FCE5DF] text-xs font-bold text-[#CB382D] flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}

          {/* Quick Pick from Replicated Workers */}
          {workers.length > 0 && (
            <div>
              <span className="micro-label text-[#526057] block mb-2">
                QUICK PICK FROM REPLICATED WORKERS ({workers.length})
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 comic-inset">
                {workers.map((w) => (
                  <button
                    key={w.id + w.phoneNumber}
                    type="button"
                    onClick={() => {
                      setPhoneNumber(w.phoneNumber);
                      setErrorMsg(null);
                    }}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg border border-[#232B28] text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      phoneNumber === w.phoneNumber
                        ? 'bg-[#1B4332] text-[#FFFFFF]'
                        : 'bg-[#FFFDF8] text-[#19231F] hover:bg-[#D9E6A5]'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{w.name}</span>
                    {w.syncState === 'pending_upload' && (
                      <span className="text-[9px] font-mono bg-[#E8C547] text-[#19231F] px-1 rounded">LOCAL</span>
                    )}
                  </button>
                ))}
              </div>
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

          <form onSubmit={handleSignInSubmit} className="space-y-3">
            <div>
              <label htmlFor="signin-phone" className="block text-xs font-bold text-[#19231F] mb-1">
                Registered Mobile Number (पंजीकृत मोबाइल) *
              </label>
              <input
                id="signin-phone"
                type="text"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+919876543210"
                className="w-full min-h-[44px] px-3 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl font-mono font-bold text-sm text-[#19231F] shadow-[2px_2px_0px_#232B28]"
              />
            </div>

            <div>
              <label htmlFor="signin-pin" className="block text-xs font-bold text-[#19231F] mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#826020]" />
                <span>Access PIN or Aadhaar Last-4 (यदि सेट हो तो पिन दर्ज करें)</span>
              </label>
              <input
                id="signin-pin"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                value={pinOrAadhaar}
                onChange={(e) => setPinOrAadhaar(e.target.value)}
                placeholder="Enter PIN (leave empty if no PIN set on card)"
                className="w-full min-h-[44px] px-3 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl font-mono font-bold text-sm text-[#19231F] shadow-[2px_2px_0px_#232B28]"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="comic-btn-emerald w-full py-3 px-4 text-sm font-black flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{isLoading ? 'VERIFYING...' : 'SIGN IN (ड्यूटी लॉगिन करें)'}</span>
            </button>
          </form>

          {/* Footer shortcuts: Offline Register & Password-Locked Admin Access */}
          <div className="pt-3 border-t border-[#D8CCB9] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRegisterLabour();
              }}
              className="min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#232B28] bg-[#F4EDE0] hover:bg-[#D9E6A5] text-xs font-bold text-[#19231F] flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-[#1B4332]" />
              <span>New Worker? Register Offline</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestAdminLock();
              }}
              className="min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#232B28] bg-[#172B63] hover:bg-[#232B28] text-xs font-bold text-[#FFFDF8] flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-4 h-4 text-[#E8C547]" />
              <span>Request Admin Access</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SignInModal;
