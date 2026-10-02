import { beforeEach, describe, expect, it } from 'vitest';
import { assertForeignKeys, migrate, userVersion } from './migrate';
import { MIGRATIONS } from './migrations';
import { checkinRepo, isCheckinComplete } from './repos/checkin';
import { profileRepo, restingHrRepo } from './repos/profile';
import { openSqlJsDb, type SqlJsDb } from './sqljs';
import type { Migration } from './types';

let db: SqlJsDb;
beforeEach(async () => {
  db = await openSqlJsDb();
});

describe('migrations', () => {
  it('applies the initial schema and sets user_version', async () => {
    expect(await userVersion(db)).toBe(0);
    const r = await migrate(db, MIGRATIONS);
    expect(r).toEqual({ from: 0, to: 1 });
    expect(await userVersion(db)).toBe(1);
    const tables = await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
    expect(tables.map((t) => t.name)).toEqual([
      'cardio_entry', 'checkin', 'exercise', 'exercise_muscle', 'exercise_revision', 'profile',
      'report', 'report_revision', 'resting_hr', 'set_entry', 'workout', 'workout_exercise',
    ]);
  });

  it('is idempotent', async () => {
    await migrate(db, MIGRATIONS);
    expect(await migrate(db, MIGRATIONS)).toEqual({ from: 1, to: 1 });
  });

  it('calls beforeMigrate once, only when something is pending', async () => {
    const calls: Array<[number, number]> = [];
    await migrate(db, MIGRATIONS, { beforeMigrate: async (f, t) => void calls.push([f, t]) });
    await migrate(db, MIGRATIONS, { beforeMigrate: async (f, t) => void calls.push([f, t]) });
    expect(calls).toEqual([[0, 1]]);
  });

  it('a failing migration rolls back entirely and leaves the version unchanged', async () => {
    await migrate(db, MIGRATIONS);
    const bad: Migration = {
      version: 2,
      name: 'bad',
      async up(t) {
        await t.execute('CREATE TABLE should_not_exist (x INTEGER)');
        await t.run("INSERT INTO profile (id, name) VALUES (1, 'x')"); // violates NOT NULL
      },
    };
    await expect(migrate(db, [...MIGRATIONS, bad])).rejects.toMatchObject({ code: 'migration_failed' });
    expect(await userVersion(db)).toBe(1);
    const t = await db.query("SELECT name FROM sqlite_master WHERE name = 'should_not_exist'");
    expect(t).toEqual([]);
  });

  it('rejects gaps in version numbering', async () => {
    const skip: Migration = { version: 3, name: 'skip', up: async () => {} };
    await expect(migrate(db, [...MIGRATIONS, skip])).rejects.toMatchObject({ code: 'migration_failed' });
  });
});

describe('integrity', () => {
  beforeEach(() => migrate(db, MIGRATIONS));

  it('foreign keys are enforced on this connection', async () => {
    await expect(assertForeignKeys(db)).resolves.toBeUndefined();
    await expect(
      db.run("INSERT INTO exercise_muscle (exercise_id, muscle, role) VALUES ('nope', 'chest', 'primary')"),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('CHECK constraints reject impossible values', async () => {
    await expect(
      db.run("INSERT INTO checkin (local_date, stress, created_at, updated_at) VALUES ('2026-10-02', 11, 't', 't')"),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.run(
        `INSERT INTO exercise (id, name, search_key, type, tracking_mode, equipment, increment_kg, rep_min, rep_max, benchmark, created_at, updated_at)
         VALUES ('e1', 'Leg press', 'leg press', 'resistance', 'weighted', 'machine', 5, 8, 12, 'squat', 't', 't')`,
      ),
    ).rejects.toThrow(/CHECK/); // benchmark requires barbell
  });

  it('deleting an exercise cascades to its muscles', async () => {
    await db.run(
      `INSERT INTO exercise (id, name, search_key, type, tracking_mode, equipment, increment_kg, rep_min, rep_max, created_at, updated_at)
       VALUES ('e1', 'Squat', 'squat', 'resistance', 'weighted', 'barbell', 2.5, 5, 8, 't', 't')`,
    );
    await db.run("INSERT INTO exercise_muscle VALUES ('e1', 'quads', 'primary')");
    await db.run("DELETE FROM exercise WHERE id = 'e1'");
    expect(await db.query('SELECT * FROM exercise_muscle')).toEqual([]);
  });

  it('tx rolls back all statements on failure', async () => {
    await expect(
      db.tx(async (t) => {
        await t.run("INSERT INTO resting_hr VALUES ('2026-01-01', 60, 't', 't')");
        await t.run("INSERT INTO resting_hr VALUES ('2026-01-02', 999, 't', 't')");
      }),
    ).rejects.toThrow();
    expect(await db.query('SELECT * FROM resting_hr')).toEqual([]);
  });
});

describe('profile + resting HR repos', () => {
  beforeEach(() => migrate(db, MIGRATIONS));

  it('creates, reads and patches the single profile', async () => {
    expect(await profileRepo.get(db)).toBeNull();
    const p = await profileRepo.create(db, {
      name: '  Sina ',
      dob: '1996-05-10',
      heightCm: 180,
      sex: 'M',
      language: 'fa',
      reportCalendar: 'jalali',
      createdLocalDate: '2026-10-02',
    });
    expect(p).toMatchObject({ name: 'Sina', trainingScoreBias: 0.5, notifyTime: '09:00', notifyEnabled: true, reducedMotion: false });
    const u = await profileRepo.update(db, { trainingScoreBias: 0.7, reducedMotion: true });
    expect(u).toMatchObject({ trainingScoreBias: 0.7, reducedMotion: true, name: 'Sina' });
    await expect(profileRepo.update(db, { notifyTime: '9am' })).rejects.toThrow(/CHECK/);
  });

  it('resting HR is effective-dated', async () => {
    await restingHrRepo.set(db, '2026-01-01', 62);
    await restingHrRepo.set(db, '2026-06-01', 58);
    expect(await restingHrRepo.effectiveAt(db, '2025-12-31')).toBeNull();
    expect(await restingHrRepo.effectiveAt(db, '2026-03-01')).toBe(62);
    expect(await restingHrRepo.effectiveAt(db, '2026-06-01')).toBe(58);
    await restingHrRepo.set(db, '2026-06-01', 57);
    expect(await restingHrRepo.effectiveAt(db, '2026-09-01')).toBe(57);
  });
});

describe('checkin repo', () => {
  beforeEach(() => migrate(db, MIGRATIONS));

  it('merges partial fields and keeps missing values missing', async () => {
    const a = await checkinRepo.upsert(db, '2026-10-02', { sleepH: 7.5, weightKg: 80.2 });
    expect(a).toMatchObject({ sleepH: 7.5, weightKg: 80.2, stress: null, intake: null });
    expect(isCheckinComplete(a)).toBe(false);
    const b = await checkinRepo.upsert(db, '2026-10-02', { stress: 4, intake: 5, napH: 0, waterL: 2.25 });
    expect(b).toMatchObject({ sleepH: 7.5, weightKg: 80.2, stress: 4, intake: 5, napH: 0, waterL: 2.25 });
    expect(isCheckinComplete(b)).toBe(true);
    const c = await checkinRepo.upsert(db, '2026-10-02', { weightKg: null });
    expect(c.weightKg).toBeNull();
    expect(c.sleepH).toBe(7.5);
  });

  it('ranges and looks back for the latest weight', async () => {
    await checkinRepo.upsert(db, '2026-09-01', { weightKg: 81 });
    await checkinRepo.upsert(db, '2026-09-20', { weightKg: 80 });
    await checkinRepo.upsert(db, '2026-10-05', { weightKg: 79 });
    expect((await checkinRepo.range(db, '2026-09-01', '2026-09-30')).map((c) => c.localDate)).toEqual(['2026-09-01', '2026-09-20']);
    expect(await checkinRepo.latestWeightBefore(db, '2026-10-01', 30)).toBe(80);
    expect(await checkinRepo.latestWeightBefore(db, '2026-10-01', 5)).toBeNull();
  });
});
