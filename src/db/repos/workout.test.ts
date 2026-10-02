import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../migrate';
import { MIGRATIONS } from '../migrations';
import { openSqlJsDb, type SqlJsDb } from '../sqljs';
import { exerciseRepo, ExerciseError } from './exercise';
import { hasPerformedEntry, workoutRepo, WorkoutError } from './workout';

let db: SqlJsDb;
let squatId: string;
let runId: string;
let plankId: string;

beforeEach(async () => {
  db = await openSqlJsDb();
  await migrate(db, MIGRATIONS);
  squatId = (await exerciseRepo.create(db, { name: 'Back Squat', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', benchmark: 'squat', repMin: 5, repMax: 8, muscles: [{ muscle: 'quads', role: 'primary' }, { muscle: 'glutes', role: 'secondary' }] })).id;
  runId = (await exerciseRepo.create(db, { name: 'Run', type: 'cardio', trackingMode: 'cardio', equipment: 'other', muscles: [] })).id;
  plankId = (await exerciseRepo.create(db, { name: 'Plank', type: 'resistance', trackingMode: 'hold', equipment: 'bodyweight', muscles: [{ muscle: 'abs', role: 'primary' }] })).id;
});

describe('exerciseRepo', () => {
  it('validates input', async () => {
    const base = { type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', muscles: [{ muscle: 'chest', role: 'primary' }] } as const;
    await expect(exerciseRepo.create(db, { ...base, name: '  ' })).rejects.toMatchObject({ code: 'empty_name' });
    await expect(exerciseRepo.create(db, { ...base, name: 'Bench', muscles: [] })).rejects.toMatchObject({ code: 'needs_primary_muscle' });
    await expect(exerciseRepo.create(db, { ...base, name: 'Leg press', equipment: 'machine', benchmark: 'squat' })).rejects.toMatchObject({ code: 'benchmark_requires_barbell' });
    await expect(exerciseRepo.create(db, { ...base, name: 'X', type: 'cardio' })).rejects.toMatchObject({ code: 'type_mode_mismatch' });
    await expect(exerciseRepo.create(db, { ...base, name: 'X', repMin: 10, repMax: 8 })).rejects.toMatchObject({ code: 'bad_rep_range' });
    await expect(exerciseRepo.create(db, { ...base, name: 'X', repMax: 1001 })).rejects.toMatchObject({ code: 'invalid_value' }); // backup limit (I2-06)
    await expect(exerciseRepo.create(db, { ...base, name: 'X', incrementKg: 1000.5 })).rejects.toMatchObject({ code: 'invalid_value' });
    await expect(exerciseRepo.create(db, { ...base, name: 'back  squat' })).rejects.toBeInstanceOf(ExerciseError); // duplicate (normalized)
  });

  it('search is script-insensitive and matches substrings', async () => {
    await exerciseRepo.create(db, { name: 'پرس سینه', type: 'resistance', trackingMode: 'weighted', equipment: 'barbell', muscles: [{ muscle: 'chest', role: 'primary' }] });
    expect((await exerciseRepo.search(db, 'سينه')).map((e) => e.name)).toEqual(['پرس سینه']);
    expect((await exerciseRepo.search(db, 'squat')).map((e) => e.name)).toEqual(['Back Squat']);
    expect((await exerciseRepo.search(db, '')).length).toBe(4); // the three fixtures + the one created above
  });

  it('writes a new revision only when history-affecting fields change', async () => {
    const e = await exerciseRepo.get(db, squatId);
    expect(await exerciseRepo.revisionCount(db, squatId)).toBe(1);
    const renamed = await exerciseRepo.update(db, squatId, { name: 'Squat (high bar)', incrementKg: 5, repMax: 10 });
    expect(renamed.name).toBe('Squat (high bar)');
    expect(await exerciseRepo.revisionCount(db, squatId)).toBe(1);
    const changed = await exerciseRepo.update(db, squatId, { muscles: [{ muscle: 'quads', role: 'primary' }] });
    expect(await exerciseRepo.revisionCount(db, squatId)).toBe(2);
    expect(changed.currentRevisionId).not.toBe(e!.currentRevisionId);
  });

  it('deletes only unused exercises', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' });
    await workoutRepo.addEntry(db, w.id, squatId);
    expect(await exerciseRepo.deleteUnused(db, squatId)).toBe(false);
    expect(await exerciseRepo.deleteUnused(db, plankId)).toBe(true);
    expect(await exerciseRepo.get(db, plankId)).toBeNull();
  });
});

describe('workoutRepo', () => {
  it('one draft at a time; entries use the current revision; positions re-pack on removal', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'Europe/Dublin' });
    await expect(workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' })).rejects.toMatchObject({ code: 'draft_exists' });
    const a = await workoutRepo.addEntry(db, w.id, squatId);
    const bEntry = await workoutRepo.addEntry(db, w.id, runId);
    const c = await workoutRepo.addEntry(db, w.id, plankId);
    expect([a.position, bEntry.position, c.position]).toEqual([0, 1, 2]);
    expect(a.exerciseRevisionId).toBe((await exerciseRepo.get(db, squatId))!.currentRevisionId);
    await workoutRepo.removeEntry(db, bEntry.id);
    const after = (await workoutRepo.get(db, w.id))!;
    expect(after.entries.map((e) => [e.exercise.name, e.position])).toEqual([['Back Squat', 0], ['Plank', 1]]);
  });

  it('a later exercise edit does not reinterpret a logged entry', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' });
    const entry = await workoutRepo.addEntry(db, w.id, squatId);
    await exerciseRepo.update(db, squatId, { benchmark: null, muscles: [{ muscle: 'hamstrings', role: 'primary' }] });
    const reloaded = (await workoutRepo.get(db, w.id))!.entries[0]!;
    expect(reloaded.exerciseRevisionId).toBe(entry.exerciseRevisionId);
    expect(reloaded.exercise.benchmark).toBe('squat');
    expect(reloaded.exercise.muscles).toEqual([['glutes', 'secondary'], ['quads', 'primary']]);
  });

  it('completion requires a performed entry (planned-only does not count)', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' });
    const entry = await workoutRepo.addEntry(db, w.id, squatId);
    await workoutRepo.addSet(db, entry.id, { plannedReps: 5, plannedLoadKg: 100 });
    await expect(workoutRepo.complete(db, w.id)).rejects.toMatchObject({ code: 'nothing_performed' });
    const run = await workoutRepo.addEntry(db, w.id, runId);
    await workoutRepo.setCardio(db, run.id, { plannedDurationMin: 30 });
    await expect(workoutRepo.complete(db, w.id)).rejects.toMatchObject({ code: 'nothing_performed' });
    await workoutRepo.setCardio(db, run.id, { durationMin: 32, avgHr: 150 });
    const done = await workoutRepo.complete(db, w.id);
    expect(done.status).toBe('completed');
    expect(done.completedAt).not.toBeNull();
    await expect(workoutRepo.complete(db, w.id)).rejects.toMatchObject({ code: 'not_draft' });
  });

  it('a zero-rep set counts as performed; a warm-up does not', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' });
    const entry = await workoutRepo.addEntry(db, w.id, squatId);
    await workoutRepo.addSet(db, entry.id, { setType: 'warmup', reps: 5, loadKg: 60 });
    expect(hasPerformedEntry((await workoutRepo.get(db, w.id))!)).toBe(false);
    await workoutRepo.addSet(db, entry.id, { setType: 'working', reps: 0, loadKg: 140, rpe: 10 });
    expect(hasPerformedEntry((await workoutRepo.get(db, w.id))!)).toBe(true);
  });

  it('performedWorkoutDates applies the predicate in SQL and de-duplicates', async () => {
    const mk = async (date: string, performed: boolean) => {
      const w = await workoutRepo.createDraft(db, { localDate: date, tzName: 'UTC' });
      const e = await workoutRepo.addEntry(db, w.id, squatId);
      await workoutRepo.addSet(db, e.id, performed ? { reps: 5, loadKg: 100, rpe: 8 } : { plannedReps: 5 });
      if (performed) await workoutRepo.complete(db, w.id);
      else await db.run("UPDATE workout SET status = 'completed', completed_at = 't' WHERE id = ?", [w.id]); // bypass to simulate bad data
    };
    await mk('2026-10-01', true);
    await mk('2026-10-01', true);
    await mk('2026-10-03', false);
    await mk('2026-10-05', true);
    expect(await workoutRepo.performedWorkoutDates(db, '2026-10-01', '2026-10-31')).toEqual(['2026-10-01', '2026-10-05']);
  });

  it('lastSession returns the working sets of the latest completed workout with that exercise', async () => {
    const w1 = await workoutRepo.createDraft(db, { localDate: '2026-09-20', tzName: 'UTC' });
    const e1 = await workoutRepo.addEntry(db, w1.id, squatId);
    await workoutRepo.addSet(db, e1.id, { setType: 'warmup', reps: 5, loadKg: 60 });
    await workoutRepo.addSet(db, e1.id, { reps: 8, loadKg: 100, rpe: 8 });
    await workoutRepo.addSet(db, e1.id, { reps: 8, loadKg: 100, rpe: 8.5 });
    await workoutRepo.complete(db, w1.id);
    expect(await workoutRepo.lastSession(db, plankId)).toBeNull();
    const last = (await workoutRepo.lastSession(db, squatId))!;
    expect(last.localDate).toBe('2026-09-20');
    expect(last.sets).toEqual([{ reps: 8, loadKg: 100, seconds: null, rpe: 8 }, { reps: 8, loadKg: 100, seconds: null, rpe: 8.5 }]);
    expect(await workoutRepo.lastSession(db, squatId, '2026-09-20')).toBeNull();
  });

  it('repeat builds a draft with planned values from the progression rules and no heart rate', async () => {
    const w1 = await workoutRepo.createDraft(db, { localDate: '2026-09-20', tzName: 'UTC' });
    const sq = await workoutRepo.addEntry(db, w1.id, squatId);
    for (let i = 0; i < 3; i++) await workoutRepo.addSet(db, sq.id, { reps: 8, loadKg: 100, rpe: 8 }); // all at rep_max 8, RPE ≤ 8.5 → +2.5, reps 5
    const run = await workoutRepo.addEntry(db, w1.id, runId);
    await workoutRepo.setCardio(db, run.id, { durationMin: 30, avgHr: 150 });
    await workoutRepo.complete(db, w1.id);

    const d = await workoutRepo.repeat(db, w1.id, { localDate: '2026-09-22', tzName: 'UTC' });
    expect(d.status).toBe('draft');
    expect(d.sourceWorkoutId).toBe(w1.id);
    expect(d.entries.map((e) => e.exercise.name)).toEqual(['Back Squat', 'Run']);
    const sets = d.entries[0]!.sets;
    expect(sets).toHaveLength(3);
    expect(sets.every((s) => s.plannedLoadKg === 102.5 && s.plannedReps === 5 && s.reps === null && s.loadKg === null)).toBe(true);
    expect(d.entries[1]!.cardio).toMatchObject({ plannedDurationMin: 30, durationMin: null, avgHr: null });
    expect(hasPerformedEntry(d)).toBe(false);
  });

  it('listCompleted summarizes newest first', async () => {
    for (const date of ['2026-10-01', '2026-10-03']) {
      const w = await workoutRepo.createDraft(db, { localDate: date, tzName: 'UTC' });
      const e = await workoutRepo.addEntry(db, w.id, squatId);
      await workoutRepo.addSet(db, e.id, { reps: 5, loadKg: 100, rpe: 8 });
      await workoutRepo.addSet(db, e.id, { plannedReps: 5 });
      await workoutRepo.complete(db, w.id);
    }
    const list = await workoutRepo.listCompleted(db);
    expect(list.map((w) => w.localDate)).toEqual(['2026-10-03', '2026-10-01']);
    expect(list[0]).toMatchObject({ entryCount: 1, performedSets: 1, exerciseNames: ['Back Squat'] });
    // Cursor paging, stable with two workouts on the same day (I2-12).
    const w2 = await workoutRepo.createDraft(db, { localDate: '2026-10-03', tzName: 'UTC', startedAt: '2026-10-03T06:00:00.000Z' });
    const e2 = await workoutRepo.addEntry(db, w2.id, squatId);
    await workoutRepo.addSet(db, e2.id, { reps: 5, loadKg: 100 });
    await workoutRepo.complete(db, w2.id);
    const page1 = await workoutRepo.listCompleted(db, { limit: 2 });
    expect(page1).toHaveLength(2);
    const page2 = await workoutRepo.listCompleted(db, { limit: 2, before: { localDate: page1[1]!.localDate, startedAt: page1[1]!.startedAt } });
    expect(page2.map((w) => w.id)).toEqual([list[1]!.id]);
    expect(new Set([...page1, ...page2].map((w) => w.id)).size).toBe(3);
  });

  it('a failed repeat leaves the draft it was going to replace (IR-04)', async () => {
    const draft = await workoutRepo.createDraft(db, { localDate: '2026-09-20', tzName: 'UTC' });
    await expect(workoutRepo.repeatReplacingDraft(db, 'no-such-workout', draft.id, { localDate: '2026-09-20', tzName: 'UTC' })).rejects.toMatchObject({ code: 'not_found' });
    expect(await workoutRepo.get(db, draft.id)).not.toBeNull();
  });

  it('repeat plans from the latest session, not the chosen one (R09)', async () => {
    const good = await workoutRepo.createDraft(db, { localDate: '2026-09-10', tzName: 'UTC' });
    const g = await workoutRepo.addEntry(db, good.id, squatId);
    for (let i = 0; i < 3; i++) await workoutRepo.addSet(db, g.id, { reps: 8, loadKg: 100, rpe: 8 });
    await workoutRepo.complete(db, good.id);
    const failed = await workoutRepo.createDraft(db, { localDate: '2026-09-17', tzName: 'UTC' });
    const f = await workoutRepo.addEntry(db, failed.id, squatId);
    await workoutRepo.addSet(db, f.id, { reps: 3, loadKg: 102.5, rpe: 10 }); // missed rep_min 5
    await workoutRepo.complete(db, failed.id);

    const d = await workoutRepo.repeat(db, good.id, { localDate: '2026-09-20', tzName: 'UTC' });
    expect(d.entries[0]!.sets).toHaveLength(3); // structure from the chosen workout
    expect(d.entries[0]!.sets[0]).toMatchObject({ plannedLoadKg: 95, plannedReps: 5 }); // reduce from the latest (failed) session: 102.5 − max(2.5, 5%) → 97.375 → 95
  });

  it('lastSession returns only performed sets under the logged mode (R10)', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-09-20', tzName: 'UTC' });
    const e = await workoutRepo.addEntry(db, w.id, squatId);
    await workoutRepo.addSet(db, e.id, { reps: 5, loadKg: null, rpe: 8 }); // reps without load: not performed
    const run = await workoutRepo.addEntry(db, w.id, runId);
    await workoutRepo.setCardio(db, run.id, { durationMin: 20 });
    await workoutRepo.complete(db, w.id); // completed through cardio
    const last = (await workoutRepo.lastSession(db, squatId))!;
    expect(last.mode).toBe('weighted');
    expect(last.sets).toEqual([]);
    await exerciseRepo.update(db, squatId, { trackingMode: 'per_hand', equipment: 'dumbbell', benchmark: null });
    expect((await workoutRepo.lastSession(db, squatId))!.mode).toBe('weighted'); // the revision it was logged under
  });

  it('lastSession sees every occurrence of the exercise in the session (I3-10)', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-09-20', tzName: 'UTC' });
    const first = await workoutRepo.addEntry(db, w.id, squatId);
    await workoutRepo.addSet(db, first.id, { reps: 3, loadKg: 100, rpe: 10 }); // missed rep_min 5
    const again = await workoutRepo.addEntry(db, w.id, squatId);
    await workoutRepo.addSet(db, again.id, { reps: 8, loadKg: 90, rpe: 8 });
    await workoutRepo.complete(db, w.id);
    const last = (await workoutRepo.lastSession(db, squatId))!;
    expect(last.sets.map((s) => s.reps)).toEqual([3, 8]);
    // Rule 1 (missed reps) must win over the later top-of-range set.
    const { suggestNext } = await import('@/domain/progression');
    expect(suggestNext({ mode: 'weighted', incrementKg: 2.5, repMin: 5, repMax: 8 }, last.sets)).toMatchObject({ rule: 'missed_reps_reduce' });
  });

  it('a completed workout cannot lose its last performed entry (R12)', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' });
    const e = await workoutRepo.addEntry(db, w.id, squatId);
    const s = await workoutRepo.addSet(db, e.id, { reps: 5, loadKg: 100, rpe: 8 });
    await workoutRepo.complete(db, w.id);
    await expect(workoutRepo.removeSet(db, s.id)).rejects.toMatchObject({ code: 'nothing_performed' });
    await expect(workoutRepo.updateSet(db, s.id, { reps: null })).rejects.toMatchObject({ code: 'nothing_performed' });
    await expect(workoutRepo.removeEntry(db, e.id)).rejects.toMatchObject({ code: 'nothing_performed' });
    const after = (await workoutRepo.get(db, w.id))!;
    expect(after.entries[0]!.sets[0]).toMatchObject({ reps: 5, loadKg: 100 }); // rolled back
    await workoutRepo.addSet(db, e.id, { reps: 5, loadKg: 100 });
    await workoutRepo.removeSet(db, s.id); // fine once another performed set exists
  });

  it('rejects values its own backup would refuse (R13)', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' });
    const e = await workoutRepo.addEntry(db, w.id, squatId);
    await expect(workoutRepo.addSet(db, e.id, { reps: 5.5, loadKg: 100 })).rejects.toMatchObject({ code: 'invalid_value' });
    await expect(workoutRepo.addSet(db, e.id, { reps: -1, loadKg: 100 })).rejects.toMatchObject({ code: 'invalid_value' });
    await expect(workoutRepo.addSet(db, e.id, { reps: 5, loadKg: 100, rpe: 8.25 })).rejects.toMatchObject({ code: 'invalid_value' });
    const s = await workoutRepo.addSet(db, e.id, { reps: 5, loadKg: 100, rpe: 8 });
    await expect(workoutRepo.updateSet(db, s.id, { seconds: 1.5 })).rejects.toMatchObject({ code: 'invalid_value' });
    const run = await workoutRepo.addEntry(db, w.id, runId);
    await expect(workoutRepo.setCardio(db, run.id, { avgHr: 300 })).rejects.toMatchObject({ code: 'invalid_value' });
    await expect(workoutRepo.setCardio(db, run.id, { avgHr: 150.5 })).rejects.toMatchObject({ code: 'invalid_value' });
    expect(await db.query('SELECT COUNT(*) AS n FROM set_entry')).toEqual([{ n: 1 }]);
  });

  it('deleting a workout cascades', async () => {
    const w = await workoutRepo.createDraft(db, { localDate: '2026-10-01', tzName: 'UTC' });
    const e = await workoutRepo.addEntry(db, w.id, squatId);
    await workoutRepo.addSet(db, e.id, { reps: 5, loadKg: 100 });
    await workoutRepo.delete(db, w.id);
    expect(await db.query('SELECT * FROM set_entry')).toEqual([]);
    expect(await db.query('SELECT * FROM workout_exercise')).toEqual([]);
  });
});
