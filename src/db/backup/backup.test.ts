import { beforeEach, describe, expect, it } from 'vitest';
import { decryptText, encryptText, isEncryptedEnvelope, WrongPasswordError } from '@/platform/crypto';
import { migrate } from '../migrate';
import { MIGRATIONS } from '../migrations';
import { checkinRepo } from '../repos/checkin';
import { profileRepo, restingHrRepo } from '../repos/profile';
import { seriesRepo } from '../repos/series';
import { openSqlJsDb, type SqlJsDb } from '../sqljs';
import { exportAll } from './exportData';
import { importAll, validateBackup } from './importData';

let db: SqlJsDb;
beforeEach(async () => {
  db = await openSqlJsDb();
  await migrate(db, MIGRATIONS);
  await profileRepo.create(db, { name: 'A', dob: '1990-01-01', heightCm: 170, sex: 'F', language: 'en', reportCalendar: 'gregorian', createdLocalDate: '2026-09-01' });
  await seriesRepo.start(db, 'gregorian', '2026-09-01');
  await restingHrRepo.set(db, '2026-09-01', 60);
  await checkinRepo.upsert(db, '2026-09-02', { sleepH: 7, weightKg: 60.5 });
  await db.run(
    `INSERT INTO exercise (id, name, search_key, type, tracking_mode, equipment, increment_kg, rep_min, rep_max, benchmark, created_at, updated_at)
     VALUES ('e1', 'Squat', 'squat', 'resistance', 'weighted', 'barbell', 2.5, 5, 8, 'squat', 't', 't')`,
  );
  await db.run("INSERT INTO exercise_muscle VALUES ('e1', 'quads', 'primary')");
});

describe('export / validate / import', () => {
  it('round-trips every table', async () => {
    const env = await exportAll(db);
    expect(env.format).toBe('fittrack-backup');
    expect(env.schemaVersion).toBe(1);
    expect(env.data.profile).toHaveLength(1);
    expect(env.data.report_series).toHaveLength(1);
    expect(env.data.exercise_muscle).toEqual([{ exercise_id: 'e1', muscle: 'quads', role: 'primary' }]);

    const v = validateBackup(JSON.parse(JSON.stringify(env)));
    expect(v.ok).toBe(true);

    const target = await openSqlJsDb();
    await migrate(target, MIGRATIONS);
    if (v.ok) await importAll(target, v.envelope);
    expect(await exportAll(target)).toEqual({ ...env, exportedAt: expect.any(String) });
    expect((await profileRepo.get(target))?.name).toBe('A');
    expect(await restingHrRepo.effectiveAt(target, '2026-10-01')).toBe(60);
  });

  it('import replaces existing data, not merges', async () => {
    const env = await exportAll(db);
    await checkinRepo.upsert(db, '2026-09-03', { sleepH: 8 });
    await importAll(db, env);
    expect((await checkinRepo.range(db, '2026-09-01', '2026-09-30')).map((c) => c.localDate)).toEqual(['2026-09-02']);
  });

  it('imported reports are marked stale (untrusted caches)', async () => {
    const series = (await seriesRepo.current(db))!;
    await db.run(
      `INSERT INTO report (id, series_id, calendar, period_key, period_start, period_end, state, calc_version, rules_key, inputs_json, source_fingerprint, results_json, computed_at, created_at, updated_at)
       VALUES ('r1', ?, 'gregorian', 'g:2026-09', '2026-09-01', '2026-09-30', 'complete', 1, 'k', '{}', 'f', '{}', 't', 't', 't')`,
      [series.id],
    );
    const env = await exportAll(db);
    expect(env.data.report![0]!.state).toBe('complete');
    await importAll(db, env);
    expect(await db.query('SELECT state FROM report')).toEqual([{ state: 'stale' }]);
  });

  it('rejects wrong format, newer versions and unknown tables/columns', () => {
    expect(validateBackup({ format: 'other' })).toMatchObject({ ok: false });
    expect(validateBackup({ format: 'fittrack-backup', version: 99, schemaVersion: 1, data: {} })).toMatchObject({ ok: false });
    expect(validateBackup({ format: 'fittrack-backup', version: 1, schemaVersion: 99, data: {} })).toMatchObject({ ok: false });
    const v = validateBackup({ format: 'fittrack-backup', version: 1, schemaVersion: 1, data: { nope: [], checkin: [{ local_date: 'x', bogus: 1, created_at: 't', updated_at: 't' }] } });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors.join('\n')).toMatch(/Unknown table "nope"[\s\S]*unknown column "bogus"/);
  });

  it('reports type, range, enum, duplicate-key and dangling-reference errors', async () => {
    const env = await exportAll(db);
    env.data.checkin!.push({ local_date: '2026-09-02', sleep_h: 30, nap_h: null, water_l: null, weight_kg: null, stress: 'high', intake: null, created_at: 't', updated_at: 't' });
    env.data.exercise_muscle!.push({ exercise_id: 'ghost', muscle: 'chest', role: 'tertiary' });
    const v = validateBackup(env);
    expect(v.ok).toBe(false);
    if (!v.ok) {
      const text = v.errors.join('\n');
      expect(text).toMatch(/checkin\[1\]\.sleep_h must be within 0\.\.24/);
      expect(text).toMatch(/checkin\[1\]\.stress must be a number/);
      expect(text).toMatch(/checkin\[1\]: duplicate key 2026-09-02/);
      expect(text).toMatch(/exercise_muscle\[1\]\.role must be one of/);
      expect(text).toMatch(/exercise_muscle\[1\]\.exercise_id references missing exercise ghost/);
    }
  });

  it('rejects a completed workout with no performed entry (R03 at import)', () => {
    const base = { format: 'fittrack-backup', version: 1, schemaVersion: 1 } as const;
    const w = { id: 'w1', status: 'completed', started_at: 't', completed_at: 't', local_date: '2026-09-01', tz_name: 'UTC', source_workout_id: null, notes: null, created_at: 't', updated_at: 't' };
    const bad = validateBackup({ ...base, data: { workout: [w] } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toMatch(/completed but has no performed entry/);
  });

  it('a failing import leaves the existing data untouched', async () => {
    const env = await exportAll(db);
    // Passes JS validation shape-wise but violates a DB CHECK (benchmark on a machine exercise).
    env.data.exercise!.push({ ...env.data.exercise![0]!, id: 'e2', search_key: 'leg press', equipment: 'machine' });
    await expect(importAll(db, env)).rejects.toThrow();
    expect((await exportAll(db)).data).toEqual({ ...env.data, exercise: env.data.exercise!.slice(0, 1) });
  });

  it('self-references inside workout are validated after the table is read', () => {
    const base = { status: 'draft', started_at: 't', completed_at: null, local_date: '2026-09-01', tz_name: 'UTC', notes: null, created_at: 't', updated_at: 't' };
    const ok = validateBackup({ format: 'fittrack-backup', version: 1, schemaVersion: 1, data: { workout: [{ id: 'w2', source_workout_id: 'w1', ...base }, { id: 'w1', source_workout_id: null, ...base }] } });
    expect(ok.ok).toBe(true);
    const bad = validateBackup({ format: 'fittrack-backup', version: 1, schemaVersion: 1, data: { workout: [{ id: 'w2', source_workout_id: 'w9', ...base }] } });
    expect(bad.ok).toBe(false);
  });
});

describe('password encryption', () => {
  it('round-trips and rejects the wrong password', async () => {
    const env = await encryptText('{"hello":"world"}', 'pw-۱۲۳', 1000);
    expect(isEncryptedEnvelope(env)).toBe(true);
    expect(await decryptText(env, 'pw-۱۲۳')).toBe('{"hello":"world"}');
    await expect(decryptText(env, 'nope')).rejects.toBeInstanceOf(WrongPasswordError);
  });
  it('refuses an empty password', async () => {
    await expect(encryptText('x', '')).rejects.toThrow();
  });
});
