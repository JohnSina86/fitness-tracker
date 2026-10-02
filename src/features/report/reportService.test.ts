import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { checkinRepo } from '@/db/repos/checkin';
import { exerciseRepo } from '@/db/repos/exercise';
import { profileRepo, restingHrRepo, type Profile } from '@/db/repos/profile';
import { seriesRepo } from '@/db/repos/series';
import { workoutRepo } from '@/db/repos/workout';
import { openSqlJsDb, type SqlJsDb } from '@/db/sqljs';
import { ensureReports, recomputeAllUnderCurrentRules } from './reportService';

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
  it('creates one report per closed period and is idempotent', async () => {
    const first = await ensureReports(db, profile, '2026-10-02');
    expect(first.map((r) => [r.periodKey, r.state])).toEqual([['g:2026-09', 'complete']]);
    const again = await ensureReports(db, profile, '2026-10-02');
    expect(again[0]!.revisionCount).toBe(0);
    expect(again[0]!.computedAt).toBe(first[0]!.computedAt);
  });

  it('concurrent callers share one run (no duplicate revisions)', async () => {
    await ensureReports(db, profile, '2026-10-02');
    // Change source data so a recompute is due, then call four times at once.
    await checkinRepo.upsert(db, '2026-09-20', { weightKg: 79 });
    const results = await Promise.all([1, 2, 3, 4].map(() => ensureReports(db, profile, '2026-10-02')));
    expect(results.every((r) => r[0]!.revisionCount === 1)).toBe(true);
    expect(await db.query('SELECT COUNT(*) AS n FROM report_revision')).toEqual([{ n: 1 }]);
  });

  it('recomputes under retained rules when source data changes; settings changes do not touch it', async () => {
    const [r1] = await ensureReports(db, profile, '2026-10-02');
    const changedProfile = await profileRepo.update(db, { trainingScoreBias: 0.9 });
    const [r2] = await ensureReports(db, changedProfile, '2026-10-02');
    expect(r2!.revisionCount).toBe(0);
    expect(r2!.inputs.rules.bias).toBe(0.5);
    // Edit a workout in the period → fingerprint differs → recompute under the retained bias 0.5.
    const w = (await workoutRepo.listBetween(db, '2026-09-01', '2026-09-01'))[0]!;
    await workoutRepo.updateSet(db, w.entries[0]!.sets[0]!.id, { loadKg: 150 });
    const [r3] = await ensureReports(db, changedProfile, '2026-10-02');
    expect(r3!.revisionCount).toBe(1);
    expect(r3!.inputs.rules.bias).toBe(0.5);
    expect(r3!.sourceFingerprint).not.toBe(r1!.sourceFingerprint);
    // The explicit action applies the new bias.
    const [r4] = await recomputeAllUnderCurrentRules(db, changedProfile, '2026-10-02');
    expect(r4!.inputs.rules.bias).toBe(0.9);
    expect(r4!.revisionCount).toBe(2);
  });

  it('a stale (imported) report is recomputed on open', async () => {
    const [r] = await ensureReports(db, profile, '2026-10-02');
    await db.run("UPDATE report SET state = 'stale'");
    const [after] = await ensureReports(db, profile, '2026-10-02');
    expect(after!.state).toBe('complete');
    expect(after!.revisionCount).toBe(r!.revisionCount + 1);
  });
});
