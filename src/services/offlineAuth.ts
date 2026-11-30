/**
 * Offline-First Cryptographic Auth, Worker PIN Verification & Admin Lock Service
 * Supports full registration and sign-in while offline using PBKDF2-SHA256,
 * without storing plaintext passwords or secret tokens in browser storage.
 */

import type { RegisteredLabour, SignedInAccount } from '../types.ts';

const ACTIVE_ACCOUNT_KEY = 'shramik_sakshi_active_account_v1';

// Salted PBKDF2-SHA256 verifier (100,000 iterations, 32 bytes) for offline Admin access lock.
const ADMIN_LOCK_SALT_HEX = 'f0bddeca969ac44e39055fdae6376269';
const ADMIN_LOCK_DIGEST_HEX = 'a360930377b49a9d9c14c53b95ae9049dd023331e14f8c3d544772d3e8271c6f';

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  let diff = 0;
  for (let i = 0; i < aHex.length; i++) {
    diff |= aHex.charCodeAt(i) ^ bHex.charCodeAt(i);
  }
  return diff === 0;
}

// Pure-JS SHA-256 + HMAC-SHA256 + PBKDF2 fallback for non-secure HTTP LAN contexts where crypto.subtle may be absent
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Pure(data: Uint8Array): Uint8Array {
  const len = data.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let i = 0; i < paddedLen; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = ((w[j - 15] >>> 7) | (w[j - 15] << 25)) ^ ((w[j - 15] >>> 18) | (w[j - 15] << 14)) ^ (w[j - 15] >>> 3);
      const s1 = ((w[j - 2] >>> 17) | (w[j - 2] << 15)) ^ ((w[j - 2] >>> 19) | (w[j - 2] << 13)) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let j = 0; j < 64; j++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[j] + w[j]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => ov.setUint32(idx * 4, val, false));
  return out;
}

function hmacSha256Pure(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const k = key.length > 64 ? sha256Pure(key) : key;
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  ipad.fill(0x36);
  opad.fill(0x5c);
  for (let i = 0; i < k.length; i++) {
    ipad[i] ^= k[i];
    opad[i] ^= k[i];
  }
  const inner = new Uint8Array(64 + msg.length);
  inner.set(ipad);
  inner.set(msg, 64);
  const innerHash = sha256Pure(inner);
  const outer = new Uint8Array(64 + 32);
  outer.set(opad);
  outer.set(innerHash, 64);
  return sha256Pure(outer);
}

function pbkdf2Sha256Pure(password: string, salt: Uint8Array, iterations: number, keyLen = 32): Uint8Array {
  const pwdBytes = new TextEncoder().encode(password);
  const block1Input = new Uint8Array(salt.length + 4);
  block1Input.set(salt);
  block1Input[salt.length + 3] = 1;
  let u = hmacSha256Pure(pwdBytes, block1Input);
  const t = new Uint8Array(u);
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256Pure(pwdBytes, u);
    for (let j = 0; j < 32; j++) t[j] ^= u[j];
  }
  return t.slice(0, keyLen);
}

export async function derivePbkdf2Hex(secret: string, saltHex: string, iterations: number): Promise<string> {
  const saltBytes = hexToBytes(saltHex);
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;

  if (subtle) {
    try {
      const keyMaterial = await subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
      );
      const bits = await subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: saltBytes as BufferSource,
          iterations,
          hash: 'SHA-256',
        },
        keyMaterial,
        256
      );
      return bytesToHex(new Uint8Array(bits));
    } catch {
      // Fallback below
    }
  }

  return bytesToHex(pbkdf2Sha256Pure(secret, saltBytes, iterations, 32));
}

export async function computeSha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  if (subtle) {
    try {
      const digest = await subtle.digest('SHA-256', data);
      return bytesToHex(new Uint8Array(digest));
    } catch {}
  }
  return bytesToHex(sha256Pure(data));
}

function randomSaltHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLen; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytesToHex(bytes);
}

export async function hashUserPin(pin: string): Promise<string> {
  const clean = pin.trim();
  const saltHex = randomSaltHex(16);
  const hashHex = await derivePbkdf2Hex(clean, saltHex, 60000);
  return `pbkdf2_sha256$${saltHex}$${hashHex}`;
}

export async function verifyUserPin(pin: string, storedHash?: string): Promise<boolean> {
  if (!pin || !storedHash || !storedHash.startsWith('pbkdf2_sha256$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, saltHex, expectedHex] = parts;
  const candidateHex = await derivePbkdf2Hex(pin.trim(), saltHex, 60000);
  return constantTimeEqualHex(candidateHex, expectedHex);
}

export async function verifyAdminPasswordOffline(candidate: string): Promise<boolean> {
  if (!candidate || !candidate.trim()) return false;
  const derivedHex = await derivePbkdf2Hex(candidate.trim(), ADMIN_LOCK_SALT_HEX, 100000);
  return constantTimeEqualHex(derivedHex, ADMIN_LOCK_DIGEST_HEX);
}

export function getActiveSignedInAccount(): SignedInAccount | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ACTIVE_ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SignedInAccount;
    if (parsed && parsed.phoneNumber) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveActiveSignedInAccount(account: SignedInAccount | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!account) {
      localStorage.removeItem(ACTIVE_ACCOUNT_KEY);
      return;
    }
    // Never persist administrator privilege across cold reloads (keeps password lock enforced on new sessions)
    const persistedRole = account.role === 'administrator' ? 'worker' : account.role;
    localStorage.setItem(
      ACTIVE_ACCOUNT_KEY,
      JSON.stringify({
        ...account,
        role: persistedRole,
      })
    );
  } catch {}
}

export async function authenticateWorkerLocally(
  workers: RegisteredLabour[],
  phoneNumber: string,
  pinOrAadhaar: string
): Promise<{ success: boolean; worker?: RegisteredLabour; error?: string }> {
  const cleanPhone = phoneNumber.startsWith('+')
    ? phoneNumber.replace(/\s+/g, '')
    : `+${phoneNumber.replace(/\D/g, '')}`;

  const worker = workers.find((w) => w.phoneNumber === cleanPhone);
  if (!worker) {
    return {
      success: false,
      error: 'Worker mobile number not found in local replica directory. Please register first.',
    };
  }

  // If the worker set a cryptographic PIN during registration, verify it via PBKDF2-SHA256
  if (worker.pinHash) {
    const ok = await verifyUserPin(pinOrAadhaar, worker.pinHash);
    if (!ok) {
      return { success: false, error: 'Incorrect Access PIN for this mobile number.' };
    }
    return { success: true, worker };
  }

  // Legacy seed workers without a custom PIN verify via Aadhaar last-4 (if present) or offline confirmation
  if (worker.aadhaarLastFour && pinOrAadhaar.trim()) {
    if (worker.aadhaarLastFour !== pinOrAadhaar.trim()) {
      return {
        success: false,
        error: 'Credential mismatch. Enter your 4-digit Aadhaar last-4 or leave blank for quick kiosk access.',
      };
    }
  }

  return { success: true, worker };
}
