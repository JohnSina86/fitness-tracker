import { Capacitor } from '@capacitor/core';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { exportAll } from '@/db/backup/exportData';
import { importAll, validateBackup, type Validation } from '@/db/backup/importData';
import { BACKUP_MAX_BYTES } from '@/db/backup/schema';
import { dataGeneration, dataLock } from '@/db/lifecycle';
import type { Db } from '@/db/types';
import { decryptText, encryptText, isEncryptedEnvelope, WrongPasswordError, type EncryptedEnvelope } from './crypto';
import { readPickedText, readPrivateText, saveUserText, shareText, stamp, writePrivateText, type SavedFile } from './files';

const native = () => Capacitor.isNativePlatform();

/** Where the previous data is kept across an import: app-private, durable (not cache), never public. */
const SAFETY_PATH = 'safety/pre-import-latest.json';

export interface ExportResult {
  fileName: string;
  /** Where it was saved; null in the browser (downloaded). */
  saved: SavedFile | null;
  text: string;
}

/** Builds the backup (optionally encrypted) and saves it to Documents, or to the cache when Documents is refused. */
export async function exportBackup(db: Db, password: string | null): Promise<ExportResult> {
  const envelope = await exportAll(db);
  const plain = JSON.stringify(envelope);
  const text = password ? JSON.stringify(await encryptText(plain, password)) : plain;
  const fileName = `fitness-tracker-backup-${stamp()}${password ? '.enc' : ''}.json`;
  const saved = await saveUserText(`FitnessTracker/${fileName}`, text);
  return { fileName, saved, text };
}

export async function shareBackup(r: ExportResult, title: string): Promise<void> {
  await shareText(r.fileName, r.text, title);
}

export interface PickedFile {
  name: string;
  text: string;
}

/**
 * Lets the user choose a backup file. Returns null when cancelled. The size
 * is checked from the picker's metadata BEFORE the file is read (the picker
 * would otherwise load and base64-encode the whole file in native memory);
 * an unknown size is refused rather than guessed.
 */
export async function pickBackupFile(): Promise<PickedFile | null> {
  if (native()) {
    const res = await FilePicker.pickFiles({ types: ['application/json', 'text/plain', 'application/octet-stream'], limit: 1, readData: false });
    const f = res.files[0];
    if (!f) return null;
    if (typeof f.size !== 'number' || !Number.isFinite(f.size) || !f.path) throw new Error('file_size_unknown');
    if (f.size > BACKUP_MAX_BYTES) throw new Error('file_too_large');
    const text = await readPickedText(f.path);
    if (text.length > BACKUP_MAX_BYTES) throw new Error('file_too_large');
    return { name: f.name, text };
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      if (f.size > BACKUP_MAX_BYTES) return reject(new Error('file_too_large'));
      resolve({ name: f.name, text: await f.text() });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export type Inspection =
  | { kind: 'needs_password'; envelope: EncryptedEnvelope }
  | { kind: 'invalid'; errors: string[] }
  | { kind: 'ready'; validation: Extract<Validation, { ok: true }> };

/** Parses a picked file; decrypts when a password is given. Never touches the DB. */
export async function inspectBackup(text: string, password: string | null): Promise<Inspection> {
  if (text.length > BACKUP_MAX_BYTES) return { kind: 'invalid', errors: ['file_too_large'] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'invalid', errors: ['not_json'] };
  }
  if (isEncryptedEnvelope(parsed)) {
    if (!password) return { kind: 'needs_password', envelope: parsed };
    try {
      parsed = JSON.parse(await decryptText(parsed, password));
    } catch (e) {
      return { kind: 'invalid', errors: [e instanceof WrongPasswordError ? 'wrong_password' : 'decrypt_failed'] };
    }
  }
  const v = validateBackup(parsed);
  return v.ok ? { kind: 'ready', validation: v } : { kind: 'invalid', errors: v.errors };
}

/**
 * Replaces all data with the validated backup. Snapshot, safety write and
 * replacement run inside ONE database transaction: the connection's FIFO lock
 * keeps every other writer out for the whole swap, so nothing saved meanwhile
 * can be missing from the snapshot and then erased. The snapshot goes to
 * app-private durable storage (never public, never the cache) and can be
 * restored or shared from the Backup screen. Bumps the data generation.
 */
export function performImport(db: Db, validation: Extract<Validation, { ok: true }>): Promise<void> {
  return dataLock.run(async () => {
    await db.tx(async (t) => {
      const current = await exportAll(t);
      await writePrivateText(SAFETY_PATH, JSON.stringify(current));
      await importAll(t, validation.envelope);
    });
    dataGeneration.current += 1;
  });
}

export interface SafetyCopy {
  exportedAt: string;
  text: string;
}

/** The private pre-import copy, if one exists. Its validity is checked on restore, not here. */
export async function latestSafetyCopy(): Promise<SafetyCopy | null> {
  const text = await readPrivateText(SAFETY_PATH);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as { exportedAt?: unknown };
    return { exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : '', text };
  } catch {
    return null;
  }
}

/** Undo the last import: the private copy is validated and swapped in like any backup (the data it replaces becomes the new private copy). */
export async function restoreSafetyCopy(db: Db): Promise<Validation> {
  const copy = await latestSafetyCopy();
  if (!copy) return { ok: false, errors: ['no_safety_copy'] };
  const inspection = await inspectBackup(copy.text, null);
  if (inspection.kind !== 'ready') return { ok: false, errors: inspection.kind === 'invalid' ? inspection.errors : ['decrypt_failed'] };
  await performImport(db, inspection.validation);
  return inspection.validation;
}

export async function shareSafetyCopy(title: string): Promise<boolean> {
  const copy = await latestSafetyCopy();
  if (!copy) return false;
  await shareText(`fitness-tracker-pre-import-${copy.exportedAt.replace(/[:.]/g, '-') || stamp()}.json`, copy.text, title);
  return true;
}
