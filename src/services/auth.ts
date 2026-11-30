import type { UserRole } from '../types.ts';
import { apiUrl } from '../utils/apiBase.ts';
import { verifyAdminPasswordOffline } from './offlineAuth.ts';

// Legacy storage keys purged on load/clear so sensitive session tokens stay strictly in JS memory
const LEGACY_TOKEN_KEY = 'shramik_sakshi_auth_token_v2';
const LEGACY_USER_KEY = 'shramik_sakshi_auth_user_v2';

export interface AuthSessionUser {
  uid: string;
  email: string;
  role: UserRole;
  phoneNumber?: string;
  name?: string;
  offlineAdminUnlocked?: boolean;
}

let activeToken: string | null = null;
let activeUser: AuthSessionUser | null = null;

function purgeLegacyStorageTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_USER_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_USER_KEY);
  } catch {}
}

if (typeof window !== 'undefined') {
  purgeLegacyStorageTokens();
}

export function getStoredAuthToken(): string | null {
  return activeToken;
}

export function getStoredAuthUser(): AuthSessionUser | null {
  return activeUser;
}

export function saveAuthSession(token: string | null, user: AuthSessionUser): void {
  activeToken = token;
  activeUser = user;
  purgeLegacyStorageTokens();
}

export function clearAuthSession(): void {
  activeToken = null;
  activeUser = null;
  purgeLegacyStorageTokens();
}

/**
 * Initializes or refreshes a worker/employer session in memory with the server.
 * Administrator sessions must be unlocked explicitly via requestAdminUnlockSession().
 */
export async function obtainAuthSession(
  role: UserRole = 'worker',
  phoneNumber: string = '+919876543210',
  name?: string,
  idToken?: string
): Promise<{ token: string; user: AuthSessionUser }> {
  // Never blindly mint administrator sessions here; keep existing admin token if already unlocked in memory
  if (role === 'administrator' && activeUser?.role === 'administrator' && activeToken) {
    return { token: activeToken, user: activeUser };
  }

  const safeRequestedRole: UserRole = role === 'administrator' ? 'worker' : role;
  const payload: any = { role: safeRequestedRole, phoneNumber, name };
  if (idToken) {
    payload.idToken = idToken;
  }

  const res = await fetch(apiUrl('/api/auth/session'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to authenticate session');
  }

  const data = await res.json();
  const token = data.token;
  const user: AuthSessionUser = {
    uid: data.user.uid,
    email: data.user.email,
    role: data.user.role as UserRole,
    phoneNumber: data.user.phoneNumber,
    name: data.user.name,
  };

  saveAuthSession(token, user);
  return { token, user };
}

/**
 * Password-locked Admin Unlock (Online + Offline capable).
 * Verifies the Admin lock password and switches completely to Administrator mode.
 */
export async function requestAdminUnlockSession(
  passcode: string,
  phoneNumber: string = '+919811122233',
  name: string = 'Chief Labor Inspector (Admin)'
): Promise<{ user: AuthSessionUser; offlineMode: boolean }> {
  const cleanCode = passcode.trim();
  if (!cleanCode) {
    throw new Error('Admin access password is required.');
  }

  // Try server verification first when online
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const res = await fetch(apiUrl('/api/auth/admin-unlock'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: cleanCode, phoneNumber, name }),
      });

      if (res.status === 401 || res.status === 403) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Incorrect Admin access password.');
      }

      if (res.ok) {
        const data = await res.json();
        const user: AuthSessionUser = {
          uid: data.user.uid,
          email: data.user.email,
          role: 'administrator',
          phoneNumber: data.user.phoneNumber,
          name: data.user.name,
          offlineAdminUnlocked: false,
        };
        saveAuthSession(data.token, user);
        return { user, offlineMode: false };
      }
    } catch (err: any) {
      // Rethrow explicit wrong password errors; fall through to offline check on network errors
      if (err?.message?.toLowerCase().includes('incorrect') || err?.message?.toLowerCase().includes('forbidden')) {
        throw err;
      }
    }
  }

  // Offline Admin Lock Verification (PBKDF2-SHA256)
  const validOffline = await verifyAdminPasswordOffline(cleanCode);
  if (!validOffline) {
    throw new Error('Incorrect Admin access password.');
  }

  const offlineAdminUser: AuthSessionUser = {
    uid: `admin-offline-${phoneNumber.replace(/\D/g, '') || 'node'}`,
    email: 'admin@shramik-sakshi.local',
    role: 'administrator',
    phoneNumber,
    name,
    offlineAdminUnlocked: true,
  };
  saveAuthSession(null, offlineAdminUser);
  return { user: offlineAdminUser, offlineMode: true };
}

/**
 * Robust fetch wrapper that guarantees an Authorization Bearer token is attached.
 * If token is missing, initializes session first. If 401 occurs, refreshes token and retries once.
 */
export async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  let token = getStoredAuthToken();

  if (!token) {
    try {
      const currentUser = getStoredAuthUser();
      const session = await obtainAuthSession(
        currentUser?.role || 'worker',
        currentUser?.phoneNumber || '+919876543210',
        currentUser?.name
      );
      token = session.token;
    } catch (e) {
      console.warn('[Auth] Initial session creation error:', e);
    }
  }

  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const targetUrl = apiUrl(url);
  let response = await fetch(targetUrl, { ...options, headers });

  if (response.status === 401) {
    try {
      const currentUser = getStoredAuthUser();
      const session = await obtainAuthSession(
        currentUser?.role === 'administrator' ? 'worker' : (currentUser?.role || 'worker'),
        currentUser?.phoneNumber || '+919876543210',
        currentUser?.name
      );
      headers.set('Authorization', `Bearer ${session.token}`);
      response = await fetch(targetUrl, { ...options, headers });
    } catch {
      // Return the 401 if refresh fails
    }
  }

  return response;
}
