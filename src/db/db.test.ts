import { beforeEach, describe, expect, it } from 'vitest';
import { assertForeignKeys, migrate, userVersion } from './migrate';
import { MIGRATIONS } from './migrations';
import { checkinRepo, isCheckinComplete } from './repos/checkin';
import { profileRepo, restingHrRepo } from './repos/profile';
import { seriesRepo } from './repos/series';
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
    expect(r).toEqual({ from: 0, to: 2 });
    expect(await userVersion(db)).toBe(2);
    const tables = await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
    expect(tables.map((t) => t.name)).toEqual([
      'app_meta', 'cardio_entry', 'checkin', 'exercise', 'exercise_muscle', 'exercise_revision', 'profile',
      'report', 'report_revision', 'report_series', 'resting_hr', 'set_entry', 'workout', 'workout_exercise',
    ]);
  });

  it('is idempotent', async () => {
    await migrate(db, MIGRATIONS);
    expect(await migrate(db, MIGRATIONS)).toEqual({ from: 2, to: 2 });
  });

  it('calls beforeMigrate once, only when something is pending', async () => {
    const calls: Array<[number, number]> = [];
    await migrate(db, MIGRATIONS, { beforeMigrate: async (f, t) => void calls.push([f, t]) });
    await migrate(db, MIGRATIONS, { beforeMigrate: async (f, t) => void calls.push([f, t]) });
    expect(calls).toEqual([[0, 2]]);
  });

  it('a failing migration rolls back entirely and leaves the version unchanged', async () => {
    await migrate(db, MIGRATIONS);
    const bad: Migration = {
      version: 3,
      name: 'bad',
      async up(t) {
        await t.execute('CREATE TABLE should_not_exist (x INTEGER)');
        await t.run("INSERT INTO profile (id, name) VALUES (1, 'x')"); // violates NOT NULL
      },
    };
    await expect(migrate(db, [...MIGRATIONS, bad])).rejects.toMatchObject({ code: 'migration_failed', info: { from: 2, to: 3, failedVersion: 3, appliedThrough: 2 } });
    expect(await userVersion(db)).toBe(2);
    const t = await db.query("SELECT name FROM sqlite_master WHERE name = 'should_not_exist'");
    expect(t).toEqual([]);
  });

  it('rejects gaps in version numbering', async () => {
    const skip: Migration = { version: 4, name: 'skip', up: async () => {} };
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

  it('an independent write cannot join an in-flight transaction (R01)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const failing = db.tx(async (t) => {
      await t.run("INSERT INTO resting_hr VALUES ('2026-01-01', 60, 't', 't')");
      await gate; // transaction A is open and waiting
      throw new Error('A fails');
    });
    // Independent write B, issued while A is open. It must wait for A, not join it.
    const b = db.run("INSERT INTO resting_hr VALUES ('2026-02-01', 61, 't', 't')");
    release();
    await expect(failing).rejects.toThrow('A fails');
    await b;
    expect(await db.query<{ effective_date: string }>('SELECT effective_date FROM resting_hr')).toEqual([{ effective_date: '2026-02-01' }]);
  });

  it('nested tx joins the outer transaction', async () => {
    await expect(
      db.tx(async (t) => {
        await t.run("INSERT INTO resting_hr VALUES ('2026-01-01', 60, 't', 't')");
        await t.tx(async (t2) => {
          await t2.run("INSERT INTO resting_hr VALUES ('2026-01-02', 61, 't', 't')");
        });
        throw new Error('outer fails');
      }),
    ).rejects.toThrow();
    expect(await db.query('SELECT * FROM resting_hr')).toEqual([]);
  });

  it('composite FK forbids pairing an exercise with another exercise’s revision (R02)', async () => {
    for (const id of ['a', 'b']) {
      await db.run(
        `INSERT INTO exercise (id, name, search_key, type, tracking_mode, equipment, increment_kg, rep_min, rep_max, created_at, updated_at)
         VALUES ('${id}', '${id}', '${id}', 'resistance', 'weighted', 'barbell', 2.5, 5, 8, 't', 't')`,
      );
      await db.run(`INSERT INTO exercise_revision VALUES ('rev-${id}', '${id}', 1, 'resistance', 'weighted', 'barbell', NULL, '[]', 't')`);
    }
    await db.run("INSERT INTO workout VALUES ('w', 'draft', 't', NULL, '2026-10-01', 'UTC', NULL, NULL, 't', 't')");
    await expect(db.run("INSERT INTO workout_exercise VALUES ('we', 'w', 0, 'a', 'rev-b', 't', 't')")).rejects.toThrow(/FOREIGN KEY/);
    await expect(db.run("INSERT INTO workout_exercise VALUES ('we', 'w', 0, 'a', 'rev-a', 't', 't')")).resolves.toBeTruthy();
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
    await expect(profileRepo.update(db, { notifyTime: '9am' })).rejects.toThrow(/invalid_value/); // refused by the writer, before the CHECK
    await expect(profileRepo.update(db, { notifyTime: '25:00' })).rejects.toThrow(/invalid_value/); // hours 24–29 (I4-08)
    await expect(db.run("UPDATE profile SET notify_time = '25:00'")).rejects.toThrow(/CHECK/); // and by the database itself
  });

  it('resting HR is effective-dated', async () => {
    await restingHrRepo.set(db, '2026-01-01', 62);
    await restingHrRepo.set(db, '2026-06-01', 58);
    expect(await restingHrRepo.effectiveAt(db, '2025-12-31')).toBeNull();
    expect(await restingHrRepo.effectiveAt(db, '2026-03-01')).toBe(62);
    expect(await restingHrRepo.effectiveAt(db, '2026-06-01')).toBe(58);
    await restingHrRepo.set(db, '2026-06-01', 57);
    // Writers refuse what their own backups would (I3-05): fractional bpm, out-of-range bias.
    await expect(restingHrRepo.set(db, '2026-06-01', 65.5)).rejects.toThrow(/invalid_value/);
    await expect(profileRepo.update(db, { trainingScoreBias: 2 })).rejects.toThrow(/invalid_value/);
    expect(await restingHrRepo.effectiveAt(db, '2026-09-01')).toBe(57);
  });
});

describe('report series', () => {
  beforeEach(() => migrate(db, MIGRATIONS));

  it('switching closes the open series at yesterday and opens a new one today', async () => {
    await seriesRepo.start(db, 'gregorian', '2026-09-01');
    const s = await seriesRepo.switchCalendar(db, 'jalali', '2026-10-02');
    expect(s).toMatchObject({ calendar: 'jalali', startDate: '2026-10-02', endDate: null });
    expect(await seriesRepo.all(db)).toMatchObject([{ calendar: 'gregorian', endDate: '2026-10-01' }, { calendar: 'jalali' }]);
  });

  it('same-day switch with no reports replaces the series; with reports it is refused (R16, I4-06)', async () => {
    const a = await seriesRepo.start(db, 'gregorian', '2026-10-02');
    await seriesRepo.switchCalendar(db, 'jalali', '2026-10-02');
    expect((await seriesRepo.all(db)).map((s) => s.calendar)).toEqual(['jalali']);
    expect((await seriesRepo.all(db)).some((s) => s.id === a.id)).toBe(false);

    const b = (await seriesRepo.current(db))!;
    await db.run(
      `INSERT INTO report (id, series_id, calendar, period_key, period_start, period_end, state, calc_version, rules_key, inputs_json, source_fingerprint, results_json, computed_at, created_at, updated_at)
       VALUES ('r1', ?, 'jalali', 'j:1405-06', '2026-08-23', '2026-09-22', 'complete', 1, 'k', '{}', 'f', '{}', 't', 't', 't')`,
      [b.id],
    );
    // Closing the series on its own start day would overlap the new one (a timeline the importer rejects): refused, nothing changes.
    await expect(seriesRepo.switchCalendar(db, 'gregorian', '2026-10-02')).rejects.toMatchObject({ code: 'same_day_with_reports' });
    expect(await seriesRepo.all(db)).toMatchObject([{ id: b.id, calendar: 'jalali', startDate: '2026-10-02', endDate: null }]);
    expect(await db.query('SELECT id FROM report')).toEqual([{ id: 'r1' }]);
    // The next day it works as usual.
    await seriesRepo.switchCalendar(db, 'gregorian', '2026-10-03');
    expect(await seriesRepo.all(db)).toMatchObject([{ id: b.id, endDate: '2026-10-02' }, { calendar: 'gregorian', startDate: '2026-10-03' }]);
  });

  it('refuses a switch dated before the open series started (clock moved back)', async () => {
    await seriesRepo.start(db, 'gregorian', '2026-10-02');
    await expect(seriesRepo.switchCalendar(db, 'jalali', '2026-10-01')).rejects.toMatchObject({ code: 'backdated_switch' });
    expect(await seriesRepo.all(db)).toHaveLength(1);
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
