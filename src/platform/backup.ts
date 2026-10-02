import { Capacitor } from '@capacitor/core';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { exportAll } from '@/db/backup/exportData';
import { importAll, validateBackup, type Validation } from '@/db/backup/importData';
import { BACKUP_MAX_BYTES } from '@/db/backup/schema';
import { dataLock } from '@/db/lifecycle';
import type { Db } from '@/db/types';
import { decryptText, encryptText, fromBase64, isEncryptedEnvelope, WrongPasswordError, type EncryptedEnvelope } from './crypto';
import { shareText, stamp, writeDocumentText, writePrivateText } from './files';

const native = () => Capacitor.isNativePlatform();

export interface ExportResult {
  fileName: string;
  /** Where it was saved (native Documents URI); null in the browser (downloaded). */
  uri: string | null;
  text: string;
}

/** Builds the backup (optionally encrypted) and saves it to Documents (or downloads it on web). */
export async function exportBackup(db: Db, password: string | null): Promise<ExportResult> {
  const envelope = await exportAll(db);
  const plain = JSON.stringify(envelope);
  const text = password ? JSON.stringify(await encryptText(plain, password)) : plain;
  const fileName = `fitness-tracker-backup-${stamp()}${password ? '.enc' : ''}.json`;
  const uri = await writeDocumentText(`FitnessTracker/${fileName}`, text);
  return { fileName, uri, text };
}

export async function shareBackup(r: ExportResult, title: string): Promise<void> {
  await shareText(r.fileName, r.text, title);
}

export interface PickedFile {
  name: string;
  text: string;
}

/** Lets the user choose a backup file. Returns null when cancelled. */
export async function pickBackupFile(): Promise<PickedFile | null> {
  if (native()) {
    const res = await FilePicker.pickFiles({ types: ['application/json', 'text/plain', 'application/octet-stream'], limit: 1, readData: true });
    const f = res.files[0];
    if (!f?.data) return null;
    if (f.size > BACKUP_MAX_BYTES) throw new Error('file_too_large');
    return { name: f.name, text: new TextDecoder().decode(fromBase64(f.data)) };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      if (f.size > BACKUP_MAX_BYTES) throw new Error('file_too_large');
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
 * Replaces all data with the validated backup. A copy of the current data is
 * written to app-private storage first, so a mistaken import is recoverable.
 * Runs under the shared data lock so no report run can straddle the swap.
 */
export function performImport(db: Db, validation: Extract<Validation, { ok: true }>): Promise<void> {
  return dataLock.run(async () => {
    const current = await exportAll(db);
    await writePrivateText(`safety/pre-import-${stamp()}.json`, JSON.stringify(current));
    await importAll(db, validation.envelope);
  });
}
