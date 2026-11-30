import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser, type DbUser } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: {
    uid: string;
    email: string;
    role: string; // 'worker' | 'employer' | 'administrator'
    dbId?: number;
    dbUser?: DbUser;
    phoneNumber?: string;
    name?: string;
  };
}

function resolveSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const keyFile = path.resolve('.runtime_session_key');
  try {
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

// Salted PBKDF2-SHA256 verifier (100,000 iterations, 32-byte key) for Admin lock clearance.
const DEFAULT_ADMIN_VERIFIER =
  'f0bddeca969ac44e39055fdae6376269:a360930377b49a9d9c14c53b95ae9049dd023331e14f8c3d544772d3e8271c6f';

export function verifyAdminPasscode(candidate: string): boolean {
  if (typeof candidate !== 'string') return false;
  const normalized = candidate.trim();
  if (!normalized) return false;

  const envPlain = process.env.ADMIN_PASSCODE?.trim();
  if (envPlain) {
    const a = crypto.createHash('sha256').update(normalized).digest();
    const b = crypto.createHash('sha256').update(envPlain).digest();
    return crypto.timingSafeEqual(a, b);
  }

  const verifier = process.env.ADMIN_PASSCODE_PBKDF2?.trim() || DEFAULT_ADMIN_VERIFIER;
  const [saltHex, expectedHex] = verifier.split(':');
  if (!saltHex || !expectedHex) return false;

  try {
    const derived = crypto.pbkdf2Sync(normalized, Buffer.from(saltHex, 'hex'), 100000, 32, 'sha256');
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashPinSalted(pin: string): string {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.pbkdf2Sync(pin, Buffer.from(saltHex, 'hex'), 60000, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$${saltHex}$${hashHex}`;
}

export function verifyPinSalted(pin: string, storedHash: string): boolean {
  if (!pin || !storedHash || !storedHash.startsWith('pbkdf2_sha256$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, saltHex, expectedHex] = parts;
  try {
    const derived = crypto.pbkdf2Sync(pin, Buffer.from(saltHex, 'hex'), 60000, 32, 'sha256');
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export interface SessionTokenPayload {
  uid: string;
  email: string;
  role: string;
  phoneNumber?: string;
  name?: string;
  exp: number; // UNIX timestamp ms
}

/**
 * Creates a cryptographically signed HMAC-SHA256 session token.
 * Valid for 7 days.
 */
export function createAppSessionToken(
  payload: Omit<SessionTokenPayload, 'exp'>,
  expiresInMs: number = 7 * 24 * 60 * 60 * 1000
): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Date.now() + expiresInMs,
  };
  const body = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signature = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `shk_${body}.${signature}`;
}

/**
 * Verifies a signed HMAC-SHA256 session token.
 * Returns null if signature is invalid or token is expired.
 */
export function verifyAppSessionToken(token: string): SessionTokenPayload | null {
  try {
    if (!token.startsWith('shk_')) return null;
    const raw = token.slice(4);
    const [body, signature] = raw.split('.');
    if (!body || !signature) return null;

    const expectedSignature = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSignature);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload: SessionTokenPayload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (Date.now() > payload.exp) {
      return null; // Expired
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Strict Authentication Middleware
 * Strictly requires a valid Bearer token (Firebase ID token or signed HMAC session token).
 * NEVER falls back to guest or demo users.
 */
export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Unauthorized: Authentication required. Please provide a valid Bearer token in the Authorization header.',
    });
  }

  const token = authHeader.split('Bearer ')[1].trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Empty bearer token provided.' });
  }

  // 1. Check if token is a valid signed session token
  const sessionPayload = verifyAppSessionToken(token);
  if (sessionPayload) {
    try {
      const dbUser = await getOrCreateUser(
        sessionPayload.uid,
        sessionPayload.email,
        sessionPayload.name || 'User',
        sessionPayload.role,
        sessionPayload.phoneNumber
      );
      req.user = {
        uid: sessionPayload.uid,
        email: sessionPayload.email,
        role: sessionPayload.role,
        phoneNumber: sessionPayload.phoneNumber,
        name: sessionPayload.name,
        dbId: dbUser.id,
        dbUser,
      };
      return next();
    } catch {
      req.user = {
        uid: sessionPayload.uid,
        email: sessionPayload.email,
        role: sessionPayload.role,
        phoneNumber: sessionPayload.phoneNumber,
        name: sessionPayload.name,
      };
      return next();
    }
  }

  // 2. Check if token is a Firebase ID Token
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    const role = (decodedToken.role as string) || (decodedToken.email?.includes('admin') ? 'administrator' : 'worker');
    const dbUser = await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email || `${decodedToken.uid}@shramik.local`,
      decodedToken.name || 'Registered User',
      role
    );

    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email || '',
      role: dbUser.role,
      name: dbUser.name,
      dbId: dbUser.id,
      dbUser,
    };
    return next();
  } catch {
    return res.status(401).json({
      error: 'Unauthorized: Invalid or expired authentication token. Please sign in again.',
    });
  }
};

export const requireRole = (allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized: Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: Requires one of [${allowedRoles.join(', ')}] role. Current role is '${req.user.role}'.`,
      });
    }
    next();
  };
};
