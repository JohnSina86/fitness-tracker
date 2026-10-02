import { beforeEach, describe, expect, it } from 'vitest';
import { exportAll } from '@/db/backup/exportData';
import { validateBackup } from '@/db/backup/importData';
import { dataGeneration } from '@/db/lifecycle';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { profileRepo } from '@/db/repos/profile';
import { checkinRepo } from '@/db/repos/checkin';
import { seriesRepo } from '@/db/repos/series';
import { openSqlJsDb, type SqlJsDb } from '@/db/sqljs';
import { _setPrivateStoreForTests, latestSafetyCopy, performImport, reconcileSafetyCopy, restoreSafetyCopy, type PrivateStore } from './backup';

const PENDING = 'safety/pre-import-pending.json';
const LATEST = 'safety/pre-import-latest.json';

/** In-memory private files; `failPromote` simulates a rename that is refused after the import committed. */
class MemoryStore implements PrivateStore {
  files = new Map<string, string>();
  failPromote = false;
  failWrite = false;
  failRead = false;
  async read(path: string) {
    if (this.failRead) throw new Error('I/O error');
    return this.files.get(path) ?? null;
  }
  async write(path: string, text: string) {
    if (this.failWrite) throw new Error('disk full');
    this.files.set(path, text);
  }
  async promote(from: string, to: string) {
    if (this.failPromote) throw new Error('rename refused');
    const v = this.files.get(from);
    if (v !== undefined) this.files.set(to, v);
    this.files.delete(from);
  }
  async delete(path: string) {
    this.files.delete(path);
  }
}

const profileName = async (db: SqlJsDb) => (await profileRepo.get(db))?.name;
const nameIn = (text: string) => (JSON.parse(text) as { data: { profile: Array<{ name: string }> } }).data.profile[0]!.name;

async function freshDb(name: string): Promise<SqlJsDb> {
  const db = await openSqlJsDb();
  await migrate(db, MIGRATIONS);
  await profileRepo.create(db, { name, dob: '1990-01-01', heightCm: 170, sex: 'F', language: 'en', reportCalendar: 'gregorian', createdLocalDate: '2026-09-01' });
  await seriesRepo.start(db, 'gregorian', '2026-09-01');
  return db;
}

/** A validated envelope holding the data of a database whose profile is named `name`. */
async function validatedFrom(name: string) {
  const v = validateBackup(JSON.parse(JSON.stringify(await exportAll(await freshDb(name)))));
  if (!v.ok) throw new Error(v.errors.join('; '));
  return v;
}

let db: SqlJsDb;
let store: MemoryStore;
beforeEach(async () => {
  db = await freshDb('A');
  store = new MemoryStore();
  _setPrivateStoreForTests(store);
});

describe('performImport', () => {
  it('replaces the data, keeps the previous data as the private copy, bumps the generation', async () => {
    const gen = dataGeneration.current;
    await performImport(db, await validatedFrom('B'));
    expect(await profileName(db)).toBe('B');
    expect(dataGeneration.current).toBe(gen + 1);
    expect(store.files.has(PENDING)).toBe(false);
    expect(nameIn(store.files.get(LATEST)!)).toBe('A');
  });

  it('a failure inside the transaction leaves the data, the previous copy and the generation untouched', async () => {
    await performImport(db, await validatedFrom('B')); // previous copy = A
    const gen = dataGeneration.current;
    store.failWrite = true;
    await expect(performImport(db, await validatedFrom('C'))).rejects.toThrow('disk full');
    expect(await profileName(db)).toBe('B');
    expect(dataGeneration.current).toBe(gen);
    expect(store.files.has(PENDING)).toBe(false);
    expect(nameIn(store.files.get(LATEST)!)).toBe('A');
    expect(await db.query('SELECT value FROM app_meta WHERE key = ?', ['last_import_id'])).toHaveLength(1); // still B's import
  });

  it('I5-02: a promotion failure after commit is still a committed import; the copy is finished later, never overwritten', async () => {
    await performImport(db, await validatedFrom('B')); // latest = A
    const gen = dataGeneration.current;
    store.failPromote = true;
    await expect(performImport(db, await validatedFrom('C'))).resolves.toBeUndefined();
    expect(await profileName(db)).toBe('C');
    expect(dataGeneration.current).toBe(gen + 1);
    expect(nameIn(store.files.get(PENDING)!)).toBe('B'); // kept, not promoted
    expect(nameIn(store.files.get(LATEST)!)).toBe('A');
    store.failPromote = false;
    // Reading the copy (or the next import) finishes the promotion: the right undo copy is B, not A.
    expect(nameIn((await latestSafetyCopy(db))!.text)).toBe('B');
    expect(store.files.has(PENDING)).toBe(false);
  });

  it('the next import after a stuck promotion finishes it first instead of overwriting the pending copy', async () => {
    store.failPromote = true;
    await performImport(db, await validatedFrom('B')); // pending = A (committed)
    store.failPromote = false;
    await performImport(db, await validatedFrom('C'));
    expect(nameIn(store.files.get(LATEST)!)).toBe('B');
    expect(store.files.has(PENDING)).toBe(false);
    // ...and A was promoted before being replaced, so a restore now brings back B (the previous data), as expected.
    const v = await restoreSafetyCopy(db);
    expect(v.ok).toBe(true);
    expect(await profileName(db)).toBe('B');
  });
});

describe('reconcileSafetyCopy (crash recovery)', () => {
  it('I6-01: a read failure of the pending copy stops import and restore instead of guessing', async () => {
    await performImport(db, await validatedFrom('B')); // latest = A
    store.failPromote = true;
    await performImport(db, await validatedFrom('C')); // pending = B (committed)
    store.failPromote = false;
    store.failRead = true;
    const gen = dataGeneration.current;
    await expect(performImport(db, await validatedFrom('D'))).rejects.toThrow('I/O error');
    await expect(restoreSafetyCopy(db)).rejects.toThrow('I/O error');
    expect(await profileName(db)).toBe('C');
    expect(dataGeneration.current).toBe(gen);
    expect(nameIn(store.files.get(PENDING)!)).toBe('B');
    expect(nameIn(store.files.get(LATEST)!)).toBe('A');
    store.failRead = false;
    const v = await restoreSafetyCopy(db); // once readable, the committed pending copy B is what comes back
    expect(v.ok).toBe(true);
    expect(await profileName(db)).toBe('B');
  });

  it('promotes a pending copy whose import id is the one that committed', async () => {
    store.failPromote = true;
    await performImport(db, await validatedFrom('B'));
    store.failPromote = false;
    await reconcileSafetyCopy(db);
    expect(store.files.has(PENDING)).toBe(false);
    expect(nameIn(store.files.get(LATEST)!)).toBe('A');
  });

  it('I5-01: discards a pending copy from an import that never committed, even after the data changed', async () => {
    await performImport(db, await validatedFrom('B')); // latest = A, app_meta = B's id
    const snapshot = await exportAll(db);
    store.files.set(PENDING, JSON.stringify({ ...snapshot, importId: 'never-committed' }));
    await checkinRepo.upsert(db, '2026-09-03', { sleepH: 8 }); // data now differs from the stale snapshot
    await reconcileSafetyCopy(db);
    expect(store.files.has(PENDING)).toBe(false);
    expect(nameIn(store.files.get(LATEST)!)).toBe('A'); // the real undo copy survived
  });

  it('discards an unreadable or untagged pending file', async () => {
    store.files.set(PENDING, '{not json');
    await reconcileSafetyCopy(db);
    expect(store.files.has(PENDING)).toBe(false);
    store.files.set(PENDING, JSON.stringify(await exportAll(db)));
    await reconcileSafetyCopy(db);
    expect(store.files.has(PENDING)).toBe(false);
  });

  it('restore uses the committed pending copy, not an older promoted one', async () => {
    await performImport(db, await validatedFrom('B')); // latest = A
    store.failPromote = true;
    await performImport(db, await validatedFrom('C')); // pending = B (committed), latest still A
    store.failPromote = false;
    const v = await restoreSafetyCopy(db);
    expect(v.ok).toBe(true);
    expect(await profileName(db)).toBe('B');
    expect(nameIn(store.files.get(LATEST)!)).toBe('C');
  });
});
