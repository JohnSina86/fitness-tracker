import { Capacitor } from '@capacitor/core';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { exportAll } from '@/db/backup/exportData';
import { importAll, validateBackup, type Validation } from '@/db/backup/importData';
import { BACKUP_MAX_BYTES } from '@/db/backup/schema';
import { newId } from '@/db/ids';
import { dataGeneration, dataLock } from '@/db/lifecycle';
import type { Db, DbExecutor } from '@/db/types';
import { decryptText, encryptText, isEncryptedEnvelope, WrongPasswordError, type EncryptedEnvelope } from './crypto';
import { deletePrivateText, promotePrivateText, readPickedText, readPrivateText, saveUserText, shareText, stamp, writePrivateText, type SavedFile } from './files';

const native = () => Capacitor.isNativePlatform();

/** Where the previous data is kept across an import: app-private, durable (not cache), never public. */
const SAFETY_PATH = 'safety/pre-import-latest.json';
/** The copy being prepared by an import in progress; promoted to SAFETY_PATH only after the import committed. */
const SAFETY_PENDING_PATH = 'safety/pre-import-pending.json';
/** `app_meta` key holding the id of the last import that committed (not part of any backup, so it survives the swap). */
const LAST_IMPORT_KEY = 'last_import_id';

/** The private-file operations the import path uses; swappable so the recovery logic can be unit-tested without Capacitor. */
export interface PrivateStore {
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<unknown>;
  promote(from: string, to: string): Promise<void>;
  delete(path: string): Promise<void>;
}
let store: PrivateStore = { read: readPrivateText, write: writePrivateText, promote: promotePrivateText, delete: deletePrivateText };
export function _setPrivateStoreForTests(s: PrivateStore): void {
  store = s;
}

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

async function lastImportId(db: DbExecutor): Promise<string | null> {
  const rows = await db.query<{ value: string }>('SELECT value FROM app_meta WHERE key = ?', [LAST_IMPORT_KEY]);
  return rows[0]?.value ?? null;
}

/** The id the pending copy was written for, or null when the file is missing or unreadable. */
function pendingImportId(text: string | null): string | null {
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as { importId?: unknown };
    return typeof parsed.importId === 'string' ? parsed.importId : null;
  } catch {
    return null;
  }
}

/**
 * Finishes an import that was interrupted (or whose file promotion failed)
 * after its transaction. The pending copy carries the import's id; the same id
 * is stored in `app_meta` by the import transaction itself. Equal ids mean the
 * replacement committed and the pending copy is the right undo copy; anything
 * else means the import never committed and the file is stale. The decision
 * never looks at mutable data, so edits made meanwhile cannot mislead it.
 * A read failure (not "missing") propagates: an import or restore must not
 * proceed on a guess about which copy is current. Must be called with
 * `dataLock` held.
 */
async function reconcileLocked(db: DbExecutor): Promise<void> {
  const text = await store.read(SAFETY_PENDING_PATH);
  if (text === null) return;
  const id = pendingImportId(text);
  if (id !== null && id === (await lastImportId(db))) await store.promote(SAFETY_PENDING_PATH, SAFETY_PATH);
  else await store.delete(SAFETY_PENDING_PATH);
}

/** Crash recovery for the pending copy. Called at app start (before any writer runs) and whenever the safety copy is read. */
export function reconcileSafetyCopy(db: Db): Promise<void> {
  return dataLock.run(() => reconcileLocked(db));
}

/**
 * Replaces all data with the validated backup. Snapshot, safety write and
 * replacement run inside ONE database transaction: the connection's FIFO lock
 * keeps every other writer out for the whole swap, so nothing saved meanwhile
 * can be missing from the snapshot and then erased. The snapshot is written
 * under a PENDING name, tagged with this import's id, and promoted to the real
 * safety copy only after the transaction committed; the same id is written to
 * `app_meta` inside the transaction, so recovery can tell a committed import
 * from one that rolled back. Private durable storage only.
 *
 * Once the transaction committed the import HAS happened: the generation is
 * bumped and the call succeeds even if the file promotion fails (the pending
 * copy is kept and finished by the next reconcile, which also runs at the
 * start of the next import so a retry can never overwrite it).
 */
export function performImport(db: Db, validation: Extract<Validation, { ok: true }>): Promise<void> {
  return dataLock.run(async () => {
    await reconcileLocked(db);
    const importId = newId();
    try {
      await db.tx(async (t) => {
        const current = await exportAll(t);
        await store.write(SAFETY_PENDING_PATH, JSON.stringify({ ...current, importId }));
        await importAll(t, validation.envelope);
        await t.run('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)', [LAST_IMPORT_KEY, importId]);
      });
    } catch (e) {
      await store.delete(SAFETY_PENDING_PATH).catch(() => undefined);
      throw e;
    }
    dataGeneration.current += 1;
    try {
      await store.promote(SAFETY_PENDING_PATH, SAFETY_PATH);
    } catch (e) {
      console.error('safety copy promotion failed; kept pending', e);
    }
  });
}

export interface SafetyCopy {
  exportedAt: string;
  text: string;
}

/** The private pre-import copy, if one exists (after finishing any interrupted promotion). Its validity is checked on restore, not here. */
export async function latestSafetyCopy(db: Db): Promise<SafetyCopy | null> {
  await reconcileSafetyCopy(db);
  const text = await store.read(SAFETY_PATH);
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
  const copy = await latestSafetyCopy(db);
  if (!copy) return { ok: false, errors: ['no_safety_copy'] };
  const inspection = await inspectBackup(copy.text, null);
  if (inspection.kind !== 'ready') return { ok: false, errors: inspection.kind === 'invalid' ? inspection.errors : ['decrypt_failed'] };
  await performImport(db, inspection.validation);
  return inspection.validation;
}

export async function shareSafetyCopy(db: Db, title: string): Promise<boolean> {
  const copy = await latestSafetyCopy(db);
  if (!copy) return false;
  await shareText(`fitness-tracker-pre-import-${copy.exportedAt.replace(/[:.]/g, '-') || stamp()}.json`, copy.text, title);
  return true;
}
