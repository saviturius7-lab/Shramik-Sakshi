import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, googleAuthProvider, testConnection } from '../lib/firebase';
import type { ReplicaSnapshot, UserRole } from '../types';
import {
  pushReplicaSnapshotToFirestore,
  syncFirebaseUserProfile,
  type CloudSyncStats,
} from '../services/cloudFirestoreSync';
import { obtainAuthSession } from '../services/auth';

interface FirebaseContextValue {
  firebaseUser: User | null;
  isAuthReady: boolean;
  cloudReachable: boolean;
  isSigningIn: boolean;
  cloudAuthError: string | null;
  cloudStats: CloudSyncStats;
  setCloudStats: React.Dispatch<React.SetStateAction<CloudSyncStats>>;
  databaseId: string;
  projectId: string;
  signInWithGoogle: (role?: UserRole) => Promise<User | null>;
  signOutGoogle: () => Promise<void>;
  pushCloudNow: (snapshot?: Partial<ReplicaSnapshot>) => Promise<number>;
}

const INITIAL_CLOUD_STATS: CloudSyncStats = {
  activeListeners: 0,
  cloudDocsSynced: 0,
  lastCloudSyncAt: null,
  cloudWarning: null,
};

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [cloudReachable, setCloudReachable] = useState<boolean>(false);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [cloudStats, setCloudStats] = useState<CloudSyncStats>(INITIAL_CLOUD_STATS);

  useEffect(() => {
    let mounted = true;

    testConnection()
      .then((ok) => {
        if (mounted) setCloudReachable(ok);
      })
      .catch(() => {
        if (mounted) setCloudReachable(false);
      });

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!mounted) return;
      setFirebaseUser(user);
      setIsAuthReady(true);

      if (user) {
        setCloudAuthError(null);
        setCloudReachable(true);
        syncFirebaseUserProfile(user, 'worker').catch(() => {});
        try {
          const idToken = await user.getIdToken();
          await obtainAuthSession('worker', '+919876543210', user.displayName || undefined, idToken).catch(() => {});
        } catch {}
      } else {
        setCloudStats(INITIAL_CLOUD_STATS);
      }
    });

    const handleOnline = () => {
      testConnection().then((ok) => mounted && setCloudReachable(ok)).catch(() => {});
    };
    window.addEventListener('online', handleOnline);

    return () => {
      mounted = false;
      unsub();
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const signInWithGoogle = async (role: UserRole = 'worker'): Promise<User | null> => {
    setCloudAuthError(null);
    setIsSigningIn(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (cred.user) {
        await syncFirebaseUserProfile(cred.user, role);
        const idToken = await cred.user.getIdToken();
        await obtainAuthSession(role, '+919876543210', cred.user.displayName || undefined, idToken).catch(() => {});
        setCloudReachable(true);
        return cred.user;
      }
      return null;
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return null;
        } catch (redirErr: any) {
          setCloudAuthError(redirErr?.message || 'Google Cloud sign-in failed.');
        }
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setCloudAuthError(err?.message || 'Unable to sign in with Google.');
      }
      return null;
    } finally {
      setIsSigningIn(false);
    }
  };

  const signOutGoogle = async (): Promise<void> => {
    try {
      await signOut(auth);
      setCloudStats(INITIAL_CLOUD_STATS);
    } catch (err: any) {
      setCloudAuthError(err?.message || 'Unable to sign out of Google Cloud.');
    }
  };

  const pushCloudNow = useCallback(
    async (snapshot?: Partial<ReplicaSnapshot>): Promise<number> => {
      if (!firebaseUser) return 0;
      return pushReplicaSnapshotToFirestore(firebaseUser, snapshot, (partial) => {
        setCloudStats((prev) => ({ ...prev, ...partial }));
      });
    },
    [firebaseUser]
  );

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        isAuthReady,
        cloudReachable,
        isSigningIn,
        cloudAuthError,
        cloudStats,
        setCloudStats,
        databaseId: firebaseConfig.firestoreDatabaseId,
        projectId: firebaseConfig.projectId,
        signInWithGoogle,
        signOutGoogle,
        pushCloudNow,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}

export function useFirebaseOptional(): FirebaseContextValue | undefined {
  return useContext(FirebaseContext);
}
