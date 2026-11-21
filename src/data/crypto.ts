/**
 * Application-level encryption for the private vault (Web Crypto, AES-256-GCM).
 *
 * Key hierarchy:
 *   passphrase --PBKDF2-SHA256(600k, random salt)--> KEK_p --AES-GCM wrap--> DEK
 *   recovery code (256-bit random, shown once) --HKDF-SHA256--> KEK_r --AES-GCM wrap--> DEK
 * The DEK encrypts records/blobs. Only wrapped forms are persisted. The unwrapped DEK lives
 * in memory (non-extractable) in the side panel only, and is dropped on lock / idle / panel close.
 * Nothing here is ever sent to Firebase: the backend cannot recover a lost passphrase AND recovery code.
 */
import { dbGet, dbPut } from './db';

export const PBKDF2_ITERATIONS = 600_000;
const VAULT_META_KEY = 'vault';

export interface EncryptedBox {
  v: 1;
  iv: string; // base64
  ct: string; // base64
}

interface VaultMeta {
  key: typeof VAULT_META_KEY;
  version: 1;
  salt: string;
  iterations: number;
  wrappedByPassphrase: EncryptedBox;
  wrappedByRecovery: EncryptedBox;
  createdAt: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64 = {
  encode(buf: ArrayBuffer | Uint8Array): string {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  decode(s: string): Uint8Array<ArrayBuffer> {
    const bin = atob(s);
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(new ArrayBuffer(n)));
}

async function kekFromPassphrase(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

async function kekFromRecovery(code: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', code, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('daylife-vault-recovery-v1'), info: enc.encode('kek') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

async function wrap(dek: CryptoKey, kek: CryptoKey): Promise<EncryptedBox> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv });
  return { v: 1, iv: b64.encode(iv), ct: b64.encode(ct) };
}

async function unwrap(box: EncryptedBox, kek: CryptoKey, extractable: boolean): Promise<CryptoKey> {
  return crypto.subtle.unwrapKey(
    'raw',
    b64.decode(box.ct),
    kek,
    { name: 'AES-GCM', iv: b64.decode(box.iv) },
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  );
}

/** Recovery codes are grouped base32-ish hex for readability: 64 hex chars in 8 groups. */
function formatRecovery(bytes: Uint8Array): string {
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.match(/.{8}/g)!.join('-');
}
function parseRecovery(code: string): Uint8Array<ArrayBuffer> {
  const hex = code.replace(/[^0-9a-f]/gi, '').toLowerCase();
  if (hex.length !== 64) throw new Error('Recovery code must contain 64 hexadecimal characters');
  const out = new Uint8Array(new ArrayBuffer(32));
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// ---------- In-memory vault session ----------
let sessionKey: CryptoKey | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let idleMs = 5 * 60_000;
const listeners = new Set<(unlocked: boolean) => void>();

function emit() {
  for (const l of listeners) l(sessionKey !== null);
}
function armIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  if (sessionKey && idleMs > 0) idleTimer = setTimeout(lockVault, idleMs);
}

export const vault = {
  onChange(fn: (unlocked: boolean) => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  isUnlocked: () => sessionKey !== null,
  setIdleMinutes(min: number) {
    idleMs = Math.max(1, Math.min(120, min)) * 60_000;
    armIdle();
  },
  /** Call on meaningful user activity to postpone auto-lock. */
  touch: armIdle,
};

export async function isVaultConfigured(): Promise<boolean> {
  return (await dbGet<VaultMeta>('meta', VAULT_META_KEY)) !== undefined;
}

/** Creates the vault. Returns the one-time recovery code that the user must store offline. */
export async function setupVault(passphrase: string, iterations = PBKDF2_ITERATIONS): Promise<{ recoveryCode: string }> {
  if (passphrase.length < 10) throw new Error('Use a passphrase of at least 10 characters');
  if (await isVaultConfigured()) throw new Error('Vault already exists');
  const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const salt = randomBytes(16);
  const recovery = randomBytes(32);
  const meta: VaultMeta = {
    key: VAULT_META_KEY,
    version: 1,
    salt: b64.encode(salt),
    iterations,
    wrappedByPassphrase: await wrap(dek, await kekFromPassphrase(passphrase, salt, iterations)),
    wrappedByRecovery: await wrap(dek, await kekFromRecovery(recovery)),
    createdAt: new Date().toISOString(),
  };
  await dbPut('meta', meta);
  // Re-import as non-extractable for the session.
  sessionKey = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', dek), 'AES-GCM', false, ['encrypt', 'decrypt']);
  armIdle();
  emit();
  return { recoveryCode: formatRecovery(recovery) };
}

export async function unlockVault(passphrase: string): Promise<void> {
  const meta = await dbGet<VaultMeta>('meta', VAULT_META_KEY);
  if (!meta) throw new Error('Vault is not set up');
  try {
    const kek = await kekFromPassphrase(passphrase, b64.decode(meta.salt), meta.iterations);
    sessionKey = await unwrap(meta.wrappedByPassphrase, kek, false);
  } catch {
    throw new Error('Incorrect passphrase');
  }
  armIdle();
  emit();
}

/** Uses the recovery code to set a new passphrase. The DEK (and so all data) is unchanged. */
export async function recoverVault(recoveryCode: string, newPassphrase: string): Promise<void> {
  if (newPassphrase.length < 10) throw new Error('Use a passphrase of at least 10 characters');
  const meta = await dbGet<VaultMeta>('meta', VAULT_META_KEY);
  if (!meta) throw new Error('Vault is not set up');
  let dek: CryptoKey;
  try {
    dek = await unwrap(meta.wrappedByRecovery, await kekFromRecovery(parseRecovery(recoveryCode)), true);
  } catch {
    throw new Error('Recovery code is not valid for this vault');
  }
  const salt = randomBytes(16);
  meta.salt = b64.encode(salt);
  meta.wrappedByPassphrase = await wrap(dek, await kekFromPassphrase(newPassphrase, salt, meta.iterations));
  await dbPut('meta', meta);
  sessionKey = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', dek), 'AES-GCM', false, ['encrypt', 'decrypt']);
  armIdle();
  emit();
}

export function lockVault(): void {
  sessionKey = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  emit();
}

function requireKey(): CryptoKey {
  if (!sessionKey) throw new VaultLockedError();
  return sessionKey;
}

export class VaultLockedError extends Error {
  constructor() {
    super('The vault is locked');
    this.name = 'VaultLockedError';
  }
}

/** Encrypts bytes. `aad` binds the ciphertext to its record id so boxes cannot be swapped between records. */
export async function encryptBytes(data: Uint8Array<ArrayBuffer>, aad: string): Promise<EncryptedBox> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, requireKey(), data);
  armIdle();
  return { v: 1, iv: b64.encode(iv), ct: b64.encode(ct) };
}
export async function decryptBytes(box: EncryptedBox, aad: string): Promise<Uint8Array> {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64.decode(box.iv), additionalData: enc.encode(aad) },
    requireKey(),
    b64.decode(box.ct),
  );
  return new Uint8Array(pt);
}
export async function encryptJson(value: unknown, aad: string): Promise<EncryptedBox> {
  return encryptBytes(enc.encode(JSON.stringify(value)), aad);
}
export async function decryptJson<T>(box: EncryptedBox, aad: string): Promise<T> {
  return JSON.parse(dec.decode(await decryptBytes(box, aad))) as T;
}

/** SHA-256 hex, used for cache keys and idempotency keys (never for secrets). */
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newId(prefix = ''): string {
  return prefix + crypto.randomUUID().replace(/-/g, '');
}
