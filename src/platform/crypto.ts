import { BACKUP_FORMAT_ENCRYPTED } from '@/db/backup/schema';

/**
 * Password-protected backups: PBKDF2-SHA256 → AES-256-GCM via WebCrypto.
 * A forgotten password means the file is unrecoverable; the UI says so.
 */
export interface EncryptedEnvelope {
  format: typeof BACKUP_FORMAT_ENCRYPTED;
  version: 1;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  ciphertext: string;
}

export const PBKDF2_ITERATIONS = 600_000;

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptText(plain: string, password: string, iterations = PBKDF2_ITERATIONS): Promise<EncryptedEnvelope> {
  if (!password) throw new Error('empty password');
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, enc.encode(plain));
  return {
    format: BACKUP_FORMAT_ENCRYPTED,
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toBase64(salt) },
    cipher: { name: 'AES-GCM', iv: toBase64(iv) },
    ciphertext: toBase64(new Uint8Array(ct)),
  };
}

export function isEncryptedEnvelope(x: unknown): x is EncryptedEnvelope {
  const e = x as Partial<EncryptedEnvelope> | null;
  return !!e && e.format === BACKUP_FORMAT_ENCRYPTED && e.version === 1 && !!e.kdf && !!e.cipher && typeof e.ciphertext === 'string';
}

export class WrongPasswordError extends Error {
  constructor() {
    super('wrong password');
    this.name = 'WrongPasswordError';
  }
}

/** Throws `WrongPasswordError` when the password doesn't open the file. */
export async function decryptText(env: EncryptedEnvelope, password: string): Promise<string> {
  if (env.kdf.name !== 'PBKDF2' || env.kdf.hash !== 'SHA-256' || env.cipher.name !== 'AES-GCM') throw new Error('unsupported cipher');
  if (!Number.isInteger(env.kdf.iterations) || env.kdf.iterations < 1 || env.kdf.iterations > 5_000_000) throw new Error('bad kdf');
  const key = await deriveKey(password, fromBase64(env.kdf.salt), env.kdf.iterations);
  try {
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(env.cipher.iv) as BufferSource }, key, fromBase64(env.ciphertext) as BufferSource);
    return dec.decode(pt);
  } catch {
    throw new WrongPasswordError();
  }
}
