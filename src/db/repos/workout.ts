import { isPerformedCardio, isPerformedSet, PERFORMED_SQL } from '@/domain/performed';
import { suggestNext, type WorkingSet } from '@/domain/progression';
import type { Benchmark, Equipment, ExerciseType, LocalDate, SetType, TrackingMode } from '@/domain/types';
import { checkValue, columnSpec } from '../backup/schema';
import { newId, nowIso } from '../ids';
import type { DbExecutor } from '../types';

export type WorkoutStatus = 'draft' | 'completed';

export interface SetEntry {
  id: string;
  position: number;
  setType: SetType;
  plannedReps: number | null;
  plannedLoadKg: number | null;
  plannedSeconds: number | null;
  reps: number | null;
  loadKg: number | null;
  seconds: number | null;
  rpe: number | null;
  excludedFromEstimates: boolean;
}

export interface CardioEntry {
  id: string;
  plannedDurationMin: number | null;
  durationMin: number | null;
  avgHr: number | null;
  hrFlag: boolean;
}

/** Snapshot of the exercise as it was when the entry was logged (from its revision + current name/settings). */
export interface EntryExercise {
  id: string;
  name: string;
  type: ExerciseType;
  trackingMode: TrackingMode;
  equipment: Equipment;
  benchmark: Benchmark | null;
  incrementKg: number;
  repMin: number;
  repMax: number;
  muscles: Array<[string, 'primary' | 'secondary']>;
}

export interface WorkoutEntry {
  id: string;
  position: number;
  exerciseId: string;
  exerciseRevisionId: string;
  exercise: EntryExercise;
  sets: SetEntry[];
  cardio: CardioEntry | null;
}

export interface Workout {
  id: string;
  status: WorkoutStatus;
  startedAt: string;
  completedAt: string | null;
  localDate: LocalDate;
  tzName: string;
  sourceWorkoutId: string | null;
  notes: string | null;
  entries: WorkoutEntry[];
}

export interface WorkoutSummary {
  id: string;
  status: WorkoutStatus;
  localDate: LocalDate;
  startedAt: string;
  entryCount: number;
  performedSets: number;
  exerciseNames: string[];
}

export type WorkoutErrorCode = 'not_found' | 'nothing_performed' | 'draft_exists' | 'not_draft' | 'invalid_value';

export class WorkoutError extends Error {
  constructor(
    public readonly code: WorkoutErrorCode,
    public readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'WorkoutError';
  }
}

/**
 * Values are checked against the same column specs the backup validator uses,
 * so nothing the app stores can be refused by its own export/import
 * (integer reps/seconds, non-negative loads, RPE 6–10 in 0.5 steps, HR range).
 */
function validateValues(table: 'set_entry' | 'cardio_entry', values: Record<string, unknown>): void {
  for (const [col, v] of Object.entries(values)) {
    if (v === undefined) continue;
    const problem = checkValue(typeof v === 'boolean' ? (v ? 1 : 0) : v, columnSpec(table, col));
    if (problem) throw new WorkoutError('invalid_value', `${col} ${problem}`);
  }
}

export type SetPatch = Partial<Omit<SetEntry, 'id' | 'position'>>;
export type CardioPatch = Partial<Omit<CardioEntry, 'id'>>;

const b = (v: boolean) => (v ? 1 : 0);

interface WorkoutRow {
  id: string;
  status: WorkoutStatus;
  started_at: string;
  completed_at: string | null;
  local_date: string;
  tz_name: string;
  source_workout_id: string | null;
  notes: string | null;
}

interface EntryRow {
  id: string;
  workout_id: string;
  position: number;
  exercise_id: string;
  exercise_revision_id: string;
  name: string;
  r_type: ExerciseType;
  r_mode: TrackingMode;
  r_equipment: Equipment;
  r_benchmark: Benchmark | null;
  r_muscles: string;
  increment_kg: number;
  rep_min: number;
  rep_max: number;
}

interface SetRow {
  id: string;
  workout_exercise_id: string;
  position: number;
  set_type: SetType;
  planned_reps: number | null;
  planned_load_kg: number | null;
  planned_seconds: number | null;
  reps: number | null;
  load_kg: number | null;
  seconds: number | null;
  rpe: number | null;
  excluded_from_estimates: number;
}

interface CardioRow {
  id: string;
  workout_exercise_id: string;
  planned_duration_min: number | null;
  duration_min: number | null;
  avg_hr: number | null;
  hr_flag: number;
}

const setFromRow = (s: SetRow): SetEntry => ({
  id: s.id,
  position: s.position,
  setType: s.set_type,
  plannedReps: s.planned_reps,
  plannedLoadKg: s.planned_load_kg,
  plannedSeconds: s.planned_seconds,
  reps: s.reps,
  loadKg: s.load_kg,
  seconds: s.seconds,
  rpe: s.rpe,
  excludedFromEstimates: s.excluded_from_estimates === 1,
});

async function loadEntries(db: DbExecutor, workoutIds: string[]): Promise<Map<string, WorkoutEntry[]>> {
  const out = new Map<string, WorkoutEntry[]>();
  if (!workoutIds.length) return out;
  const ph = workoutIds.map(() => '?').join(',');
  const entries = await db.query<EntryRow>(
    `SELECT we.id, we.workout_id, we.position, we.exercise_id, we.exercise_revision_id, e.name,
            r.type AS r_type, r.tracking_mode AS r_mode, r.equipment AS r_equipment, r.benchmark AS r_benchmark, r.muscles_json AS r_muscles,
            e.increment_kg, e.rep_min, e.rep_max
     FROM workout_exercise we
     JOIN exercise e ON e.id = we.exercise_id
     JOIN exercise_revision r ON r.id = we.exercise_revision_id
     WHERE we.workout_id IN (${ph}) ORDER BY we.workout_id, we.position`,
    workoutIds,
  );
  const entryIds = entries.map((e) => e.id);
  const eph = entryIds.map(() => '?').join(',');
  const [sets, cardio] = entryIds.length
    ? await Promise.all([
        db.query<SetRow>(`SELECT * FROM set_entry WHERE workout_exercise_id IN (${eph}) ORDER BY workout_exercise_id, position`, entryIds),
        db.query<CardioRow>(`SELECT * FROM cardio_entry WHERE workout_exercise_id IN (${eph})`, entryIds),
      ])
    : [[], []];
  const setsBy = new Map<string, SetEntry[]>();
  for (const s of sets) {
    const list = setsBy.get(s.workout_exercise_id) ?? [];
    list.push(setFromRow(s));
    setsBy.set(s.workout_exercise_id, list);
  }
  const cardioBy = new Map<string, CardioEntry>();
  for (const c of cardio) cardioBy.set(c.workout_exercise_id, { id: c.id, plannedDurationMin: c.planned_duration_min, durationMin: c.duration_min, avgHr: c.avg_hr, hrFlag: c.hr_flag === 1 });

  for (const e of entries) {
    const list = out.get(e.workout_id) ?? [];
    list.push({
      id: e.id,
      position: e.position,
      exerciseId: e.exercise_id,
      exerciseRevisionId: e.exercise_revision_id,
      exercise: {
        id: e.exercise_id,
        name: e.name,
        type: e.r_type,
        trackingMode: e.r_mode,
        equipment: e.r_equipment,
        benchmark: e.r_benchmark,
        incrementKg: e.increment_kg,
        repMin: e.rep_min,
        repMax: e.rep_max,
        muscles: JSON.parse(e.r_muscles) as Array<[string, 'primary' | 'secondary']>,
      },
      sets: setsBy.get(e.id) ?? [],
      cardio: cardioBy.get(e.id) ?? null,
    });
    out.set(e.workout_id, list);
  }
  return out;
}

async function hydrate(db: DbExecutor, rows: WorkoutRow[]): Promise<Workout[]> {
  const entries = await loadEntries(db, rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    startedAt: r.started_at,
    completedAt: r.completed_at,
    localDate: r.local_date,
    tzName: r.tz_name,
    sourceWorkoutId: r.source_workout_id,
    notes: r.notes,
    entries: entries.get(r.id) ?? [],
  }));
}

export const hasPerformedEntry = (w: Workout): boolean =>
  w.entries.some((e) => e.sets.some((s) => isPerformedSet(e.exercise.trackingMode, s)) || (e.cardio !== null && isPerformedCardio(e.cardio)));

/**
 * A completed workout must keep at least one performed entry (the same rule
 * completion enforces and import checks). Called at the end of every mutating
 * transaction; throwing rolls the mutation back.
 */
async function assertCompletedInvariant(t: DbExecutor, workoutId: string): Promise<void> {
  const w = await workoutRepo.get(t, workoutId);
  if (w && w.status === 'completed' && !hasPerformedEntry(w)) throw new WorkoutError('nothing_performed');
}

export const workoutRepo = {
  async get(db: DbExecutor, id: string): Promise<Workout | null> {
    const rows = await db.query<WorkoutRow>('SELECT * FROM workout WHERE id = ?', [id]);
    return rows[0] ? (await hydrate(db, rows))[0]! : null;
  },

  /** The single open draft, if any. */
  async getDraft(db: DbExecutor): Promise<Workout | null> {
    const rows = await db.query<WorkoutRow>("SELECT * FROM workout WHERE status = 'draft' ORDER BY started_at DESC LIMIT 1");
    return rows[0] ? (await hydrate(db, rows))[0]! : null;
  },

  async createDraft(db: DbExecutor, input: { localDate: LocalDate; tzName: string; startedAt?: string; sourceWorkoutId?: string | null }): Promise<Workout> {
    return db.tx(async (t) => {
      if (await workoutRepo.getDraft(t)) throw new WorkoutError('draft_exists');
      const id = newId();
      const ts = nowIso();
      await t.run(
        `INSERT INTO workout (id, status, started_at, completed_at, local_date, tz_name, source_workout_id, notes, created_at, updated_at)
         VALUES (?, 'draft', ?, NULL, ?, ?, ?, NULL, ?, ?)`,
        [id, input.startedAt ?? ts, input.localDate, input.tzName, input.sourceWorkoutId ?? null, ts, ts],
      );
      return (await workoutRepo.get(t, id))!;
    });
  },

  async touch(t: DbExecutor, workoutId: string): Promise<void> {
    await t.run('UPDATE workout SET updated_at = ? WHERE id = ?', [nowIso(), workoutId]);
  },

  async setNotes(db: DbExecutor, workoutId: string, notes: string | null): Promise<void> {
    await db.run('UPDATE workout SET notes = ?, updated_at = ? WHERE id = ?', [notes, nowIso(), workoutId]);
  },

  async setDate(db: DbExecutor, workoutId: string, localDate: LocalDate): Promise<void> {
    await db.run('UPDATE workout SET local_date = ?, updated_at = ? WHERE id = ?', [localDate, nowIso(), workoutId]);
  },

  /** Appends an exercise using its current revision. */
  async addEntry(db: DbExecutor, workoutId: string, exerciseId: string): Promise<WorkoutEntry> {
    return db.tx(async (t) => {
      const rev = (
        await t.query<{ id: string }>(
          'SELECT id FROM exercise_revision r WHERE exercise_id = ? AND revision = (SELECT MAX(revision) FROM exercise_revision WHERE exercise_id = r.exercise_id)',
          [exerciseId],
        )
      )[0];
      if (!rev) throw new WorkoutError('not_found');
      const pos = (await t.query<{ p: number | null }>('SELECT MAX(position) AS p FROM workout_exercise WHERE workout_id = ?', [workoutId]))[0]?.p;
      const id = newId();
      const ts = nowIso();
      await t.run(
        'INSERT INTO workout_exercise (id, workout_id, position, exercise_id, exercise_revision_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, workoutId, (pos ?? -1) + 1, exerciseId, rev.id, ts, ts],
      );
      await workoutRepo.touch(t, workoutId);
      const w = (await workoutRepo.get(t, workoutId))!;
      return w.entries.find((e) => e.id === id)!;
    });
  },

  async removeEntry(db: DbExecutor, entryId: string): Promise<void> {
    await db.tx(async (t) => {
      const row = (await t.query<{ workout_id: string }>('SELECT workout_id FROM workout_exercise WHERE id = ?', [entryId]))[0];
      if (!row) return;
      await t.run('DELETE FROM workout_exercise WHERE id = ?', [entryId]);
      // Re-pack positions so UNIQUE(workout_id, position) stays dense.
      const rest = await t.query<{ id: string }>('SELECT id FROM workout_exercise WHERE workout_id = ? ORDER BY position', [row.workout_id]);
      // Two passes avoid transient UNIQUE collisions.
      for (let i = 0; i < rest.length; i++) await t.run('UPDATE workout_exercise SET position = ? WHERE id = ?', [-(i + 1), rest[i]!.id]);
      for (let i = 0; i < rest.length; i++) await t.run('UPDATE workout_exercise SET position = ? WHERE id = ?', [i, rest[i]!.id]);
      await workoutRepo.touch(t, row.workout_id);
      await assertCompletedInvariant(t, row.workout_id);
    });
  },

  async addSet(db: DbExecutor, entryId: string, set: SetPatch = {}): Promise<SetEntry> {
    validateValues('set_entry', { set_type: set.setType, planned_reps: set.plannedReps, planned_load_kg: set.plannedLoadKg, planned_seconds: set.plannedSeconds, reps: set.reps, load_kg: set.loadKg, seconds: set.seconds, rpe: set.rpe });
    return db.tx(async (t) => {
      const pos = (await t.query<{ p: number | null }>('SELECT MAX(position) AS p FROM set_entry WHERE workout_exercise_id = ?', [entryId]))[0]?.p;
      const id = newId();
      const ts = nowIso();
      await t.run(
        `INSERT INTO set_entry (id, workout_exercise_id, position, set_type, planned_reps, planned_load_kg, planned_seconds, reps, load_kg, seconds, rpe, excluded_from_estimates, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, entryId, (pos ?? -1) + 1, set.setType ?? 'working',
          set.plannedReps ?? null, set.plannedLoadKg ?? null, set.plannedSeconds ?? null,
          set.reps ?? null, set.loadKg ?? null, set.seconds ?? null, set.rpe ?? null,
          b(set.excludedFromEstimates ?? false), ts, ts,
        ],
      );
      const wid = (await t.query<{ workout_id: string }>('SELECT workout_id FROM workout_exercise WHERE id = ?', [entryId]))[0]!.workout_id;
      await workoutRepo.touch(t, wid);
      return setFromRow((await t.query<SetRow>('SELECT * FROM set_entry WHERE id = ?', [id]))[0]!);
    });
  },

  async updateSet(db: DbExecutor, setId: string, patch: SetPatch): Promise<SetEntry> {
    const cols: Record<keyof SetPatch, string> = {
      setType: 'set_type', plannedReps: 'planned_reps', plannedLoadKg: 'planned_load_kg', plannedSeconds: 'planned_seconds',
      reps: 'reps', loadKg: 'load_kg', seconds: 'seconds', rpe: 'rpe', excludedFromEstimates: 'excluded_from_estimates',
    };
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as Array<[keyof SetPatch, unknown]>;
    validateValues('set_entry', Object.fromEntries(entries.map(([k, v]) => [cols[k], v])));
    return db.tx(async (t) => {
      if (entries.length) {
        const sets = entries.map(([k]) => `${cols[k]} = ?`).join(', ');
        const vals = entries.map(([, v]) => (typeof v === 'boolean' ? b(v) : (v as number | string | null)));
        await t.run(`UPDATE set_entry SET ${sets}, updated_at = ? WHERE id = ?`, [...vals, nowIso(), setId]);
      }
      const row = (await t.query<SetRow>('SELECT * FROM set_entry WHERE id = ?', [setId]))[0];
      if (!row) throw new WorkoutError('not_found');
      const wid = (await t.query<{ workout_id: string }>('SELECT workout_id FROM workout_exercise WHERE id = ?', [row.workout_exercise_id]))[0]!.workout_id;
      await workoutRepo.touch(t, wid);
      await assertCompletedInvariant(t, wid);
      return setFromRow(row);
    });
  },

  async removeSet(db: DbExecutor, setId: string): Promise<void> {
    await db.tx(async (t) => {
      const row = (await t.query<{ workout_exercise_id: string }>('SELECT workout_exercise_id FROM set_entry WHERE id = ?', [setId]))[0];
      if (!row) return;
      await t.run('DELETE FROM set_entry WHERE id = ?', [setId]);
      const rest = await t.query<{ id: string }>('SELECT id FROM set_entry WHERE workout_exercise_id = ? ORDER BY position', [row.workout_exercise_id]);
      for (let i = 0; i < rest.length; i++) await t.run('UPDATE set_entry SET position = ? WHERE id = ?', [-(i + 1), rest[i]!.id]);
      for (let i = 0; i < rest.length; i++) await t.run('UPDATE set_entry SET position = ? WHERE id = ?', [i, rest[i]!.id]);
      const wid = (await t.query<{ workout_id: string }>('SELECT workout_id FROM workout_exercise WHERE id = ?', [row.workout_exercise_id]))[0]!.workout_id;
      await workoutRepo.touch(t, wid);
      await assertCompletedInvariant(t, wid);
    });
  },

  /** Creates or updates the single cardio entry of a cardio exercise. avg_hr is never pre-filled. */
  async setCardio(db: DbExecutor, entryId: string, patch: CardioPatch): Promise<CardioEntry> {
    validateValues('cardio_entry', { planned_duration_min: patch.plannedDurationMin, duration_min: patch.durationMin, avg_hr: patch.avgHr });
    return db.tx(async (t) => {
      const existing = (await t.query<CardioRow>('SELECT * FROM cardio_entry WHERE workout_exercise_id = ?', [entryId]))[0];
      const ts = nowIso();
      const next = {
        planned: patch.plannedDurationMin === undefined ? (existing?.planned_duration_min ?? null) : patch.plannedDurationMin,
        duration: patch.durationMin === undefined ? (existing?.duration_min ?? null) : patch.durationMin,
        avgHr: patch.avgHr === undefined ? (existing?.avg_hr ?? null) : patch.avgHr,
        flag: patch.hrFlag === undefined ? (existing?.hr_flag ?? 0) : b(patch.hrFlag),
      };
      if (existing) {
        await t.run('UPDATE cardio_entry SET planned_duration_min = ?, duration_min = ?, avg_hr = ?, hr_flag = ?, updated_at = ? WHERE id = ?', [next.planned, next.duration, next.avgHr, next.flag, ts, existing.id]);
      } else {
        await t.run(
          'INSERT INTO cardio_entry (id, workout_exercise_id, planned_duration_min, duration_min, avg_hr, hr_flag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [newId(), entryId, next.planned, next.duration, next.avgHr, next.flag, ts, ts],
        );
      }
      const wid = (await t.query<{ workout_id: string }>('SELECT workout_id FROM workout_exercise WHERE id = ?', [entryId]))[0]!.workout_id;
      await workoutRepo.touch(t, wid);
      await assertCompletedInvariant(t, wid);
      const row = (await t.query<CardioRow>('SELECT * FROM cardio_entry WHERE workout_exercise_id = ?', [entryId]))[0]!;
      return { id: row.id, plannedDurationMin: row.planned_duration_min, durationMin: row.duration_min, avgHr: row.avg_hr, hrFlag: row.hr_flag === 1 };
    });
  },

  /** Marks a draft completed. Requires at least one performed entry (the predicate). */
  async complete(db: DbExecutor, workoutId: string, completedAt = nowIso()): Promise<Workout> {
    return db.tx(async (t) => {
      const w = await workoutRepo.get(t, workoutId);
      if (!w) throw new WorkoutError('not_found');
      if (w.status !== 'draft') throw new WorkoutError('not_draft');
      if (!hasPerformedEntry(w)) throw new WorkoutError('nothing_performed');
      await t.run("UPDATE workout SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?", [completedAt, nowIso(), workoutId]);
      return (await workoutRepo.get(t, workoutId))!;
    });
  },

  async delete(db: DbExecutor, workoutId: string): Promise<void> {
    await db.run('DELETE FROM workout WHERE id = ?', [workoutId]);
  },

  /** Newest first; `before` is a (local_date, started_at) cursor so pages stay stable with several workouts on one day. */
  async listCompleted(db: DbExecutor, opts: { limit?: number; before?: { localDate: LocalDate; startedAt: string } } = {}): Promise<WorkoutSummary[]> {
    const rows = await db.query<WorkoutRow & { entry_count: number; performed_sets: number; names: string | null }>(
      `SELECT w.*,
         (SELECT COUNT(*) FROM workout_exercise we WHERE we.workout_id = w.id) AS entry_count,
         (SELECT COUNT(*) FROM workout_exercise we JOIN exercise_revision r ON r.id = we.exercise_revision_id
            JOIN set_entry s ON s.workout_exercise_id = we.id LEFT JOIN cardio_entry c ON 0
            WHERE we.workout_id = w.id AND ${PERFORMED_SQL}) AS performed_sets,
         (SELECT GROUP_CONCAT(e.name, '\u001f') FROM workout_exercise we JOIN exercise e ON e.id = we.exercise_id WHERE we.workout_id = w.id ORDER BY we.position) AS names
       FROM workout w WHERE w.status = 'completed' ${opts.before ? 'AND (w.local_date < ? OR (w.local_date = ? AND w.started_at < ?))' : ''}
       ORDER BY w.local_date DESC, w.started_at DESC LIMIT ?`,
      [...(opts.before ? [opts.before.localDate, opts.before.localDate, opts.before.startedAt] : []), opts.limit ?? 50],
    );
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      localDate: r.local_date,
      startedAt: r.started_at,
      entryCount: r.entry_count,
      performedSets: r.performed_sets,
      exerciseNames: r.names ? r.names.split('\u001f') : [],
    }));
  },

  /** Full workouts (any status) dated within [start, end], oldest first. */
  async listBetween(db: DbExecutor, start: LocalDate, end: LocalDate): Promise<Workout[]> {
    const rows = await db.query<WorkoutRow>('SELECT * FROM workout WHERE local_date BETWEEN ? AND ? ORDER BY local_date, started_at', [start, end]);
    return hydrate(db, rows);
  },

  /** Distinct dates with a completed workout containing ≥1 performed entry (feeds eligibility and body state). */
  async performedWorkoutDates(db: DbExecutor, start: LocalDate, end: LocalDate): Promise<LocalDate[]> {
    const rows = await db.query<{ local_date: string }>(
      `SELECT DISTINCT w.local_date FROM workout w
       JOIN workout_exercise we ON we.workout_id = w.id
       JOIN exercise_revision r ON r.id = we.exercise_revision_id
       LEFT JOIN set_entry s ON s.workout_exercise_id = we.id
       LEFT JOIN cardio_entry c ON c.workout_exercise_id = we.id
       WHERE w.status = 'completed' AND w.local_date BETWEEN ? AND ? AND ${PERFORMED_SQL}
       ORDER BY w.local_date`,
      [start, end],
    );
    return rows.map((r) => r.local_date);
  },

  /**
   * Performed working sets of the most recent completed workout (before
   * `beforeDate`, if given) that contains this exercise, with the tracking
   * mode they were logged under. Callers must not apply a suggestion across
   * modes (a load means something else once an exercise changes mode).
   */
  async lastSession(db: DbExecutor, exerciseId: string, beforeDate?: LocalDate): Promise<{ workoutId: string; localDate: LocalDate; mode: TrackingMode; sets: WorkingSet[]; cardio: CardioEntry | null } | null> {
    // The latest completed workout containing the exercise, then EVERY entry of
    // that exercise in it (an exercise can appear more than once in a session),
    // in position order. Entries logged under another tracking mode than the
    // last one are left out: their loads mean something else.
    const w = (
      await db.query<{ id: string; local_date: string }>(
        `SELECT w.id, w.local_date FROM workout w
         WHERE w.status = 'completed' AND EXISTS (SELECT 1 FROM workout_exercise we WHERE we.workout_id = w.id AND we.exercise_id = ?)
         ${beforeDate ? 'AND w.local_date < ?' : ''}
         ORDER BY w.local_date DESC, w.started_at DESC LIMIT 1`,
        beforeDate ? [exerciseId, beforeDate] : [exerciseId],
      )
    )[0];
    if (!w) return null;
    const entries = await db.query<{ we_id: string; mode: TrackingMode }>(
      `SELECT we.id AS we_id, r.tracking_mode AS mode FROM workout_exercise we JOIN exercise_revision r ON r.id = we.exercise_revision_id
       WHERE we.workout_id = ? AND we.exercise_id = ? ORDER BY we.position`,
      [w.id, exerciseId],
    );
    const mode = entries[entries.length - 1]!.mode;
    const sets: WorkingSet[] = [];
    let cardio: CardioEntry | null = null;
    for (const e of entries) {
      if (e.mode !== mode) continue;
      const rows = await db.query<SetRow>("SELECT * FROM set_entry WHERE workout_exercise_id = ? AND set_type = 'working' ORDER BY position", [e.we_id]);
      for (const s of rows.map(setFromRow)) if (isPerformedSet(mode, s)) sets.push({ reps: s.reps, loadKg: s.loadKg, seconds: s.seconds, rpe: s.rpe });
      const c = (await db.query<CardioRow>('SELECT * FROM cardio_entry WHERE workout_exercise_id = ?', [e.we_id]))[0];
      if (c) cardio = { id: c.id, plannedDurationMin: c.planned_duration_min, durationMin: c.duration_min, avgHr: c.avg_hr, hrFlag: c.hr_flag === 1 };
    }
    return { workoutId: w.id, localDate: w.local_date, mode, sets, cardio };
  },

  /**
   * "Repeat a workout": a new draft with the same exercises (current revisions)
   * and set counts as the chosen workout, but planned values from the
   * progression rules applied to each exercise's LATEST completed session —
   * the same session the logger's suggestion line uses, so the two never
   * disagree. Sets carry only planned values; cardio carries only the planned
   * duration (never a heart rate).
   */
  /** Discards the open draft and builds the repeat in ONE transaction: if the repeat fails, the draft is still there. */
  async repeatReplacingDraft(db: DbExecutor, sourceWorkoutId: string, draftId: string | null, input: { localDate: LocalDate; tzName: string }): Promise<Workout> {
    return db.tx(async (t) => {
      if (draftId) await workoutRepo.delete(t, draftId);
      return workoutRepo.repeat(t, sourceWorkoutId, input);
    });
  },

  async repeat(db: DbExecutor, sourceWorkoutId: string, input: { localDate: LocalDate; tzName: string }): Promise<Workout> {
    return db.tx(async (t) => {
      const src = await workoutRepo.get(t, sourceWorkoutId);
      if (!src) throw new WorkoutError('not_found');
      const draft = await workoutRepo.createDraft(t, { ...input, sourceWorkoutId });
      for (const e of src.entries) {
        const entry = await workoutRepo.addEntry(t, draft.id, e.exerciseId);
        const spec = { mode: entry.exercise.trackingMode, incrementKg: entry.exercise.incrementKg, repMin: entry.exercise.repMin, repMax: entry.exercise.repMax };
        if (spec.mode === 'cardio') {
          const last = e.cardio?.durationMin ?? e.cardio?.plannedDurationMin ?? null;
          if (last !== null) await workoutRepo.setCardio(t, entry.id, { plannedDurationMin: last });
          continue;
        }
        const latest = await workoutRepo.lastSession(t, e.exerciseId);
        const suggestion = latest && latest.mode === spec.mode ? suggestNext(spec, latest.sets) : null;
        const working = e.sets.filter((s) => isPerformedSet(e.exercise.trackingMode, s));
        const count = Math.max(1, working.length || e.sets.length);
        for (let i = 0; i < count; i++) {
          await workoutRepo.addSet(t, entry.id, {
            setType: 'working',
            plannedReps: suggestion?.reps ?? null,
            plannedLoadKg: suggestion?.loadKg ?? null,
            plannedSeconds: suggestion?.seconds ?? null,
          });
        }
      }
      return (await workoutRepo.get(t, draft.id))!;
    });
  },
};
