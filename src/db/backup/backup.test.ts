import { beforeEach, describe, expect, it } from 'vitest';
import { decryptText, encryptText, isEncryptedEnvelope, WrongPasswordError } from '@/platform/crypto';
import { migrate } from '../migrate';
import { MIGRATIONS } from '../migrations';
import { checkinRepo } from '../repos/checkin';
import { profileRepo, restingHrRepo } from '../repos/profile';
import { seriesRepo } from '../repos/series';
import { exerciseRepo } from '../repos/exercise';
import { workoutRepo } from '../repos/workout';
import { openSqlJsDb, type SqlJsDb } from '../sqljs';
import { exportAll } from './exportData';
import { importAll, validateBackup } from './importData';
import { BACKUP_TABLES } from './schema';

/** A minimal valid envelope: every table present, one profile row, plus the given rows. */
const envelope = (partial: Record<string, unknown[]>) => {
  const data: Record<string, unknown[]> = Object.fromEntries(BACKUP_TABLES.map((t) => [t.name, []]));
  data.profile = [{ id: 1, name: 'A', dob: '1990-01-01', height_cm: 170, sex: 'F', language: 'en', report_calendar: 'gregorian', training_score_bias: 0.5, cardio_target_weekly: 300, notify_time: '09:00', notify_enabled: 1, reduced_motion: 0, tutorial_seen: 0, created_local_date: '2026-09-01', created_at: 't', updated_at: 't' }];
  data.report_series = [{ id: 'series-open', calendar: 'gregorian', start_date: '2026-09-01', end_date: null, created_at: 't' }];
  return { format: 'fittrack-backup', version: 1, schemaVersion: 1, exportedAt: '2026-10-02T00:00:00.000Z', data: { ...data, ...partial } };
};

let db: SqlJsDb;
let squatId: string;
beforeEach(async () => {
  db = await openSqlJsDb();
  await migrate(db, MIGRATIONS);
  await profileRepo.create(db, { name: 'A', dob: '1990-01-01', heightCm: 170, sex: 'F', language: 'en', reportCalendar: 'gregorian', createdLocalDate: '2026-09-01' });
  await seriesRepo.start(db, 'gregorian', '2026-09-01');
  await restingHrRepo.set(db, '2026-09-01', 60);
  await checkinRepo.upsert(db, '2026-09-02', { sleepH: 7, weightKg: 60.5 });
  // Through the repo, as the app does: an exercise always has a revision and a primary muscle.
  squatId = (await exerciseRepo.create(db, { name: 'Squat', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', benchmark: 'squat', repMin: 5, repMax: 8, muscles: [{ muscle: 'quads', role: 'primary' }] })).id;
});

describe('export / validate / import', () => {
  it('round-trips every table', async () => {
    const env = await exportAll(db);
    expect(env.format).toBe('fittrack-backup');
    expect(env.schemaVersion).toBe(1);
    expect(env.data.profile).toHaveLength(1);
    expect(env.data.report_series).toHaveLength(1);
    expect(env.data.exercise_muscle).toEqual([{ exercise_id: squatId, muscle: 'quads', role: 'primary' }]);
    expect(env.data.exercise_revision).toHaveLength(1);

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
    const v = validateBackup(envelope({ nope: [], checkin: [{ local_date: 'x', bogus: 1, created_at: 't', updated_at: 't' }] }));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors.join('\n')).toMatch(/Unknown table "nope"[\s\S]*unknown column "bogus"[\s\S]*local_date must be a date/);
  });

  it('requires every table and exactly one profile row (R02)', () => {
    const missing = validateBackup({ format: 'fittrack-backup', version: 1, schemaVersion: 1, exportedAt: '2026-10-02T00:00:00.000Z', data: {} });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors).toContain('profile: table missing');
    const twoProfiles = validateBackup(envelope({ profile: [envelope({}).data.profile![0], { ...(envelope({}).data.profile![0] as object), id: 1 }] }));
    expect(twoProfiles.ok).toBe(false);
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

  it('rejects a completed workout with no performed entry, using the revision tracking mode (R03)', () => {
    const w = { id: 'w1', status: 'completed', started_at: 't', completed_at: 't', local_date: '2026-09-01', tz_name: 'UTC', source_workout_id: null, notes: null, created_at: 't', updated_at: 't' };
    const bad = validateBackup(envelope({ workout: [w] }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toMatch(/completed but has no performed entry/);

    const ex = { id: 'e1', name: 'Squat', search_key: 'squat', type: 'resistance', tracking_mode: 'weighted', equipment: 'barbell', increment_kg: 2.5, rep_min: 5, rep_max: 8, benchmark: 'squat', archived: 0, created_at: 't', updated_at: 't' };
    const em = { exercise_id: 'e1', muscle: 'quads', role: 'primary' };
    const rev = { id: 'r1', exercise_id: 'e1', revision: 1, type: 'resistance', tracking_mode: 'weighted', equipment: 'barbell', benchmark: 'squat', muscles_json: '[["quads","primary"]]', created_at: 't' };
    const we = { id: 'we1', workout_id: 'w1', position: 0, exercise_id: 'e1', exercise_revision_id: 'r1', created_at: 't', updated_at: 't' };
    const set = (over: object) => ({ id: 's1', workout_exercise_id: 'we1', position: 0, set_type: 'working', planned_reps: null, planned_load_kg: null, planned_seconds: null, reps: 5, load_kg: null, seconds: null, rpe: 8, excluded_from_estimates: 0, created_at: 't', updated_at: 't', ...over });
    // reps without load is NOT performed for a weighted exercise (same predicate as the app).
    const noLoad = validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [rev], workout: [w], workout_exercise: [we], set_entry: [set({})] }));
    expect(noLoad.ok).toBe(false);
    const ok = validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [rev], workout: [w], workout_exercise: [we], set_entry: [set({ load_kg: 100 })] }));
    expect(ok.ok).toBe(true);
    // Embedded JSON and entry types are checked too.
    const alienMuscle = validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [{ ...rev, muscles_json: '[["wings","primary"]]' }], workout: [w], workout_exercise: [we], set_entry: [set({ load_kg: 100 })] }));
    expect(alienMuscle.ok).toBe(false);
    if (!alienMuscle.ok) expect(alienMuscle.errors[0]).toMatch(/muscles_json has unknown muscle wings/);
    const cardioOnLift = validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [rev], workout: [w], workout_exercise: [we], set_entry: [set({ load_kg: 100 })], cardio_entry: [{ id: 'c1', workout_exercise_id: 'we1', planned_duration_min: null, duration_min: 30, avg_hr: null, hr_flag: 0, created_at: 't', updated_at: 't' }] }));
    expect(cardioOnLift.ok).toBe(false);
    if (!cardioOnLift.ok) expect(cardioOnLift.errors[0]).toMatch(/belongs to a non-cardio entry/);
    const halfRep = validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [rev], workout: [w], workout_exercise: [we], set_entry: [set({ load_kg: 100, reps: 5.5 })] }));
    expect(halfRep.ok).toBe(false);
  });

  it('enforces exercise and revision semantics the app enforces (I2-05) and the envelope date (I2-15)', () => {
    const ex = { id: 'e1', name: 'Curl', search_key: 'curl', type: 'resistance', tracking_mode: 'per_hand', equipment: 'dumbbell', increment_kg: 2, rep_min: 8, rep_max: 12, benchmark: null, archived: 0, created_at: 't', updated_at: 't' };
    const em = { exercise_id: 'e1', muscle: 'biceps', role: 'primary' };
    const rev = { id: 'r1', exercise_id: 'e1', revision: 1, type: 'resistance', tracking_mode: 'per_hand', equipment: 'dumbbell', benchmark: null, muscles_json: '[["biceps","primary"]]', created_at: 't' };
    expect(validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [rev] })).ok).toBe(true);
    const dumbbellBenchmark = validateBackup(envelope({ exercise: [{ ...ex, benchmark: 'squat' }], exercise_muscle: [em], exercise_revision: [{ ...rev, benchmark: 'squat' }] }));
    expect(dumbbellBenchmark.ok).toBe(false);
    if (!dumbbellBenchmark.ok) expect(dumbbellBenchmark.errors.join('\n')).toMatch(/benchmark requires a barbell weighted lift/);
    const noRevision = validateBackup(envelope({ exercise: [ex], exercise_muscle: [em] }));
    expect(noRevision.ok).toBe(false);
    if (!noRevision.ok) expect(noRevision.errors[0]).toMatch(/has no revision/);
    const driftedRevision = validateBackup(envelope({ exercise: [{ ...ex, tracking_mode: 'weighted', equipment: 'barbell' }], exercise_muscle: [em], exercise_revision: [rev] }));
    expect(driftedRevision.ok).toBe(false);
    const noPrimary = validateBackup(envelope({ exercise: [ex], exercise_muscle: [{ ...em, role: 'secondary' }], exercise_revision: [{ ...rev, muscles_json: '[["biceps","secondary"]]' }] }));
    expect(noPrimary.ok).toBe(false);
    const noDate = validateBackup({ ...envelope({}), exportedAt: undefined });
    expect(noDate.ok).toBe(false);
  });

  it('validates the series timeline and report metadata (I3-06, I3-09)', () => {
    const open = (over: object) => ({ id: 'open', calendar: 'gregorian', start_date: '2026-09-01', end_date: null, created_at: 't', ...over });
    expect(validateBackup(envelope({ report_series: [] })).ok).toBe(false); // no open series → no reports ever
    expect(validateBackup(envelope({ report_series: [open({}), open({ id: 'open2', start_date: '2026-09-05' })] })).ok).toBe(false); // two open
    expect(validateBackup(envelope({ report_series: [open({ calendar: 'jalali' })] })).ok).toBe(false); // disagrees with the profile
    expect(validateBackup(envelope({ report_series: [open({ start_date: '2026-08-01' })] })).ok).toBe(false); // before the profile existed
    const closed = { id: 'closed', calendar: 'jalali', start_date: '2026-09-01', end_date: '2026-09-10', created_at: 't' };
    expect(validateBackup(envelope({ report_series: [closed, open({ start_date: '2026-09-11' })] })).ok).toBe(true);
    expect(validateBackup(envelope({ report_series: [closed, open({ start_date: '2026-09-10' })] })).ok).toBe(false); // overlap
    const report = (over: object) => ({ id: 'r1', series_id: 'series-open', calendar: 'gregorian', period_key: 'g:2026-09', period_start: '2026-09-01', period_end: '2026-09-30', state: 'complete', calc_version: 1, rules_key: 'k', inputs_json: '{}', source_fingerprint: 'f', results_json: '{}', computed_at: 't', created_at: 't', updated_at: 't', ...over });
    expect(validateBackup(envelope({ report: [report({})] })).ok).toBe(true);
    expect(validateBackup(envelope({ report: [report({ period_start: '2026-01-01', period_end: '2026-01-31' })] })).ok).toBe(false); // key says September, dates say January
    expect(validateBackup(envelope({ report: [report({ calendar: 'jalali' })] })).ok).toBe(false); // not the series calendar
  });

  it('requires the latest revision muscles to match the library and forbids repeated muscles (I3-07)', () => {
    const ex = { id: 'e1', name: 'Curl', search_key: 'curl', type: 'resistance', tracking_mode: 'per_hand', equipment: 'dumbbell', increment_kg: 2, rep_min: 8, rep_max: 12, benchmark: null, archived: 0, created_at: 't', updated_at: 't' };
    const em = { exercise_id: 'e1', muscle: 'biceps', role: 'primary' };
    const rev = { id: 'r1', exercise_id: 'e1', revision: 1, type: 'resistance', tracking_mode: 'per_hand', equipment: 'dumbbell', benchmark: null, muscles_json: '[["biceps","primary"]]', created_at: 't' };
    expect(validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [rev] })).ok).toBe(true);
    const drifted = validateBackup(envelope({ exercise: [ex], exercise_muscle: [{ ...em, muscle: 'quads' }], exercise_revision: [rev] }));
    expect(drifted.ok).toBe(false);
    if (!drifted.ok) expect(drifted.errors.join('\n')).toMatch(/muscles do not match exercise_muscle/);
    const repeated = validateBackup(envelope({ exercise: [ex], exercise_muscle: [em], exercise_revision: [{ ...rev, muscles_json: '[["biceps","primary"],["biceps","secondary"]]' }] }));
    expect(repeated.ok).toBe(false);
  });

  it('restores a repeated workout whatever the row order (R01)', async () => {
    const squat = await exerciseRepo.create(db, { name: 'Front squat', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', muscles: [{ muscle: 'quads', role: 'primary' }] });
    const w1 = await workoutRepo.createDraft(db, { localDate: '2026-09-10', tzName: 'UTC' });
    const e1 = await workoutRepo.addEntry(db, w1.id, squat.id);
    await workoutRepo.addSet(db, e1.id, { reps: 5, loadKg: 100, rpe: 8 });
    await workoutRepo.complete(db, w1.id);
    const w2 = await workoutRepo.repeat(db, w1.id, { localDate: '2026-09-12', tzName: 'UTC' });
    const env = await exportAll(db);
    // Force the child before its source.
    env.data.workout!.sort((a) => (a.id === w2.id ? -1 : 1));
    expect(env.data.workout![0]!.source_workout_id).toBe(w1.id);
    const target = await openSqlJsDb();
    await migrate(target, MIGRATIONS);
    await importAll(target, env);
    expect((await workoutRepo.get(target, w2.id))!.sourceWorkoutId).toBe(w1.id);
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
    const ok = validateBackup(envelope({ workout: [{ id: 'w2', source_workout_id: 'w1', ...base }, { id: 'w1', source_workout_id: null, ...base }] }));
    expect(ok.ok).toBe(true);
    const bad = validateBackup(envelope({ workout: [{ id: 'w2', source_workout_id: 'w9', ...base }] }));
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
