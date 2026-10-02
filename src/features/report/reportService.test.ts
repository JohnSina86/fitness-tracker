import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { checkinRepo } from '@/db/repos/checkin';
import { exerciseRepo } from '@/db/repos/exercise';
import { profileRepo, restingHrRepo, type Profile } from '@/db/repos/profile';
import { seriesRepo } from '@/db/repos/series';
import { workoutRepo } from '@/db/repos/workout';
import { openSqlJsDb, type SqlJsDb } from '@/db/sqljs';
import { dataGeneration, dataLock } from '@/db/lifecycle';
import { POLICY } from '@/domain/policy';
import { ensureReports, recomputeAllUnderCurrentRules, relevantRestingHrRows } from './reportService';

let db: SqlJsDb;
let profile: Profile;

beforeEach(async () => {
  db = await openSqlJsDb();
  await migrate(db, MIGRATIONS);
  profile = await profileRepo.create(db, { name: 'A', dob: '1996-05-10', heightCm: 180, sex: 'M', language: 'en', reportCalendar: 'gregorian', createdLocalDate: '2026-09-01' });
  await seriesRepo.start(db, 'gregorian', '2026-09-01');
  await restingHrRepo.set(db, '2026-09-01', 60);
  const squat = await exerciseRepo.create(db, { name: 'Squat', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', benchmark: 'squat', muscles: [{ muscle: 'quads', role: 'primary' }] });
  const bench = await exerciseRepo.create(db, { name: 'Bench', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', benchmark: 'bench', muscles: [{ muscle: 'chest', role: 'primary' }] });
  // September 2026: counted weeks start 09-07, 14, 21 (full) and 09-28 (3 days → not counted); 09-01..06 is 6 days → counted.
  for (const [date, ex] of [['2026-09-01', squat], ['2026-09-03', bench], ['2026-09-08', squat], ['2026-09-10', bench], ['2026-09-15', squat], ['2026-09-17', bench], ['2026-09-22', squat], ['2026-09-24', bench]] as const) {
    const w = await workoutRepo.createDraft(db, { localDate: date, tzName: 'UTC' });
    const e = await workoutRepo.addEntry(db, w.id, ex.id);
    await workoutRepo.addSet(db, e.id, { reps: 5, loadKg: ex === squat ? 140 : 100, rpe: 8 });
    await workoutRepo.complete(db, w.id);
    await checkinRepo.upsert(db, date, { weightKg: 80 });
  }
});

describe('ensureReports', () => {
  it('a corrected sex recomputes with that sex\'s strength targets, keeps the retained bias, and breaks comparability (IR-01)', async () => {
    const [before] = await ensureReports(db, '2026-10-02');
    expect(before!.inputs.rules.strengthTargets).toEqual(POLICY.strengthTargets.M);
    await profileRepo.update(db, { trainingScoreBias: 0.9, sex: 'F' });
    const [after] = await ensureReports(db, '2026-10-02');
    expect(after!.revisionCount).toBe(1);
    expect(after!.inputs.sex).toBe('F');
    expect(after!.inputs.rules.strengthTargets).toEqual(POLICY.strengthTargets.F);
    expect(after!.inputs.rules.bias).toBe(0.5); // retained, not today's 0.9
    expect(after!.rulesKey).not.toBe(before!.rulesKey);
    const [again] = await ensureReports(db, '2026-10-02');
    expect(again!.revisionCount).toBe(1); // stable afterwards
  });

  it('a lift whose source workout was deleted and re-logged identically gets a live link (IR-03)', async () => {
    const [before] = await ensureReports(db, '2026-10-02');
    const lift = before!.results.strength.lifts.find((l) => l.benchmark === 'squat')!;
    const old = (await workoutRepo.get(db, lift.source!.workoutId))!;
    const exerciseId = old.entries[0]!.exerciseId;
    const s0 = old.entries[0]!.sets[0]!;
    await workoutRepo.delete(db, old.id);
    const w = await workoutRepo.createDraft(db, { localDate: old.localDate, tzName: 'UTC' });
    const e = await workoutRepo.addEntry(db, w.id, exerciseId);
    await workoutRepo.addSet(db, e.id, { reps: s0.reps, loadKg: s0.loadKg, rpe: s0.rpe });
    await workoutRepo.complete(db, w.id);
    const [after] = await ensureReports(db, '2026-10-02');
    expect(after!.sourceFingerprint).toBe(before!.sourceFingerprint); // same content
    const src = after!.results.strength.lifts.find((l) => l.benchmark === 'squat')!.source!;
    expect(await workoutRepo.get(db, src.workoutId)).not.toBeNull();
  });

  it('a lift source whose workout moved to another date is re-resolved (R8-02)', async () => {
    const [before] = await ensureReports(db, '2026-10-02');
    const src = before!.results.strength.lifts.find((l) => l.benchmark === 'squat')!.source!;
    const srcWorkout = (await workoutRepo.get(db, src.workoutId))!;
    const other = (await workoutRepo.listBetween(db, '2026-09-01', '2026-09-30')).find((w) => w.id !== src.workoutId && w.entries[0]!.exerciseId === srcWorkout.entries[0]!.exerciseId && w.entries[0]!.sets[0]!.loadKg === src.loadKg && w.localDate !== src.date)!;
    // Two identical squat workouts swap dates: same content, so the fingerprint cannot see it.
    await workoutRepo.setDate(db, src.workoutId, other.localDate);
    await workoutRepo.setDate(db, other.id, src.date);
    const [after] = await ensureReports(db, '2026-10-02');
    expect(after!.sourceFingerprint).toBe(before!.sourceFingerprint);
    const now = after!.results.strength.lifts.find((l) => l.benchmark === 'squat')!.source!;
    const linked = (await workoutRepo.get(db, now.workoutId))!;
    expect(linked.localDate).toBe(now.date);
  });

  it('creates one report per closed period and is idempotent', async () => {
    const first = await ensureReports(db, '2026-10-02');
    expect(first.map((r) => [r.periodKey, r.state])).toEqual([['g:2026-09', 'complete']]);
    const again = await ensureReports(db, '2026-10-02');
    expect(again[0]!.revisionCount).toBe(0);
    expect(again[0]!.computedAt).toBe(first[0]!.computedAt);
  });

  it('concurrent callers share one run (no duplicate revisions)', async () => {
    await ensureReports(db, '2026-10-02');
    // Change source data so a recompute is due, then call four times at once.
    await checkinRepo.upsert(db, '2026-09-20', { weightKg: 79 });
    const results = await Promise.all([1, 2, 3, 4].map(() => ensureReports(db, '2026-10-02')));
    expect(results.every((r) => r[0]!.revisionCount === 1)).toBe(true);
    expect(await db.query('SELECT COUNT(*) AS n FROM report_revision')).toEqual([{ n: 1 }]);
  });

  it('recomputes under retained rules when source data changes; settings changes do not touch it', async () => {
    const [r1] = await ensureReports(db, '2026-10-02');
    await profileRepo.update(db, { trainingScoreBias: 0.9 });
    const [r2] = await ensureReports(db, '2026-10-02');
    expect(r2!.revisionCount).toBe(0);
    expect(r2!.inputs.rules.bias).toBe(0.5);
    // Edit a workout in the period → fingerprint differs → recompute under the retained bias 0.5.
    const w = (await workoutRepo.listBetween(db, '2026-09-01', '2026-09-01'))[0]!;
    await workoutRepo.updateSet(db, w.entries[0]!.sets[0]!.id, { loadKg: 150 });
    const [r3] = await ensureReports(db, '2026-10-02');
    expect(r3!.revisionCount).toBe(1);
    expect(r3!.inputs.rules.bias).toBe(0.5);
    expect(r3!.sourceFingerprint).not.toBe(r1!.sourceFingerprint);
    // The explicit action applies the new bias.
    const [r4] = await recomputeAllUnderCurrentRules(db, '2026-10-02');
    expect(r4!.inputs.rules.bias).toBe(0.9);
    expect(r4!.revisionCount).toBe(2);
  });

  it('a resting-HR change dated after the period does not revise it (R16)', async () => {
    const [r1] = await ensureReports(db, '2026-10-02');
    await restingHrRepo.set(db, '2026-10-02', 55);
    const [r2] = await ensureReports(db, '2026-10-02');
    expect(r2!.revisionCount).toBe(0);
    expect(r2!.sourceFingerprint).toBe(r1!.sourceFingerprint);
    // One effective inside the period does.
    await restingHrRepo.set(db, '2026-09-15', 58);
    const [r3] = await ensureReports(db, '2026-09-15' < '2026-10-02' ? '2026-10-02' : '2026-10-02');
    expect(r3!.revisionCount).toBe(1);
    expect(r3!.inputs.restingHrRows).toEqual([['2026-09-01', 60], ['2026-09-15', 58]]);
  });

  it('relevantRestingHrRows keeps the baseline and in-period rows only', () => {
    const rows: Array<[string, number]> = [['2026-07-01', 70], ['2026-08-20', 65], ['2026-09-15', 58], ['2026-10-02', 55]];
    expect(relevantRestingHrRows(rows, { start: '2026-09-01', end: '2026-09-30' })).toEqual([['2026-08-20', 65], ['2026-09-15', 58]]);
    expect(relevantRestingHrRows(rows, { start: '2026-06-01', end: '2026-06-30' })).toEqual([]);
  });

  it('a report with unusable or foreign-version retained rules is recomputed under current rules (R07)', async () => {
    const [r1] = await ensureReports(db, '2026-10-02');
    await db.run("UPDATE report SET inputs_json = ?", [JSON.stringify({ ...r1!.inputs, rules: { ...r1!.inputs.rules, calcVersion: 0 } })]);
    const [r2] = await ensureReports(db, '2026-10-02');
    expect(r2!.revisionCount).toBe(1);
    expect(r2!.inputs.rules.calcVersion).toBe(r1!.inputs.rules.calcVersion);
    await db.run("UPDATE report SET inputs_json = '{}', state = 'stale'");
    const [r3] = await ensureReports(db, '2026-10-02');
    expect(r3!.state).toBe('complete');
    expect(r3!.inputs.rules.bias).toBe(0.5);
  });

  it('a report run and an import cannot interleave: both take the data lock (R04)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const importing = dataLock.run(() => gate); // an "import" holding the lock
    let reportDone = false;
    const run = ensureReports(db, '2026-10-02').then(() => {
      reportDone = true;
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(reportDone).toBe(false);
    release();
    await Promise.all([importing, run]);
    expect(reportDone).toBe(true);
  });

  it('malformed retained rules are replaced by current rules, never executed (I2-01)', async () => {
    const [r1] = await ensureReports(db, '2026-10-02');
    await db.run('UPDATE report SET inputs_json = ?', [JSON.stringify({ ...r1!.inputs, rules: { ...r1!.inputs.rules, bias: 2 } })]);
    const [r2] = await ensureReports(db, '2026-10-02');
    expect(r2!.inputs.rules.bias).toBe(0.5);
    await db.run('UPDATE report SET inputs_json = ?', [JSON.stringify({ ...r1!.inputs, rules: { ...r1!.inputs.rules, strengthTargets: {} } })]);
    const [r3] = await ensureReports(db, '2026-10-02');
    expect(r3!.inputs.rules.strengthTargets.squat).toBe(2);
    expect(r3!.results.strength.component.status).toBe('available'); // computed, not crashed, under valid targets
  });

  it('stored reports outside the closed-period inventory are never returned (I2-02)', async () => {
    const series = (await seriesRepo.current(db))!;
    await db.run(
      `INSERT INTO report (id, series_id, calendar, period_key, period_start, period_end, state, calc_version, rules_key, inputs_json, source_fingerprint, results_json, computed_at, created_at, updated_at)
       VALUES ('mid', ?, 'gregorian', 'g:2026-10', '2026-10-01', '2026-10-31', 'complete', 1, 'k', '{}', 'f', '{}', 't', 't', 't')`,
      [series.id],
    );
    const all = await ensureReports(db, '2026-10-02');
    expect(all.map((r) => r.periodKey)).toEqual(['g:2026-09']);
    const again = await recomputeAllUnderCurrentRules(db, '2026-10-02');
    expect(again.map((r) => r.periodKey)).toEqual(['g:2026-09']);
  });

  it('reads the profile inside the lock and drops a promise cached before an import (I2-03)', async () => {
    const [before] = await ensureReports(db, '2026-10-02');
    const p1 = ensureReports(db, '2026-10-02');
    dataGeneration.current += 1; // an import happened
    const p2 = ensureReports(db, '2026-10-02');
    expect(p2).not.toBe(p1);
    await Promise.all([p1, p2]);
    await profileRepo.update(db, { sex: 'F' }); // imported profile differs
    const [after] = await ensureReports(db, '2026-10-02');
    expect(after!.sourceFingerprint).not.toBe(before!.sourceFingerprint); // computed with the profile read from the DB
  });

  it('a closed series never publishes a month that has not ended (I3-08)', async () => {
    await db.run("UPDATE report_series SET end_date = '2026-10-31'"); // an imported future end date
    await db.run("INSERT INTO report_series (id, calendar, start_date, end_date, created_at) VALUES ('next', 'gregorian', '2026-11-01', NULL, 't')");
    const all = await ensureReports(db, '2026-10-02');
    expect(all.map((r) => r.periodKey)).toEqual(['g:2026-09']); // October is not over
  });

  it('recomputation rewrites a report\'s calendar and bounds from the computed period (I3-09)', async () => {
    await ensureReports(db, '2026-10-02');
    await db.run("UPDATE report SET period_start = '2026-01-01', period_end = '2026-01-31', state = 'stale'");
    const [r] = await ensureReports(db, '2026-10-02');
    expect([r!.periodStart, r!.periodEnd, r!.calendar]).toEqual(['2026-09-01', '2026-09-30', 'gregorian']);
  });

  it('a stale (imported) report is recomputed on open', async () => {
    const [r] = await ensureReports(db, '2026-10-02');
    await db.run("UPDATE report SET state = 'stale'");
    const [after] = await ensureReports(db, '2026-10-02');
    expect(after!.state).toBe('complete');
    expect(after!.revisionCount).toBe(r!.revisionCount + 1);
  });
});
