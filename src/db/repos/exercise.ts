import { normalizeSearchKey } from '@/domain/numberInput';
import { POLICY } from '@/domain/policy';
import { MUSCLE_KEYS, type Benchmark, type Equipment, type ExerciseType, type MuscleKey, type MuscleRole, type TrackingMode } from '@/domain/types';
import { checkValue, columnSpec } from '../backup/schema';
import { newId, nowIso } from '../ids';
import type { DbExecutor } from '../types';

export interface ExerciseMuscle {
  muscle: MuscleKey;
  role: MuscleRole;
}

export interface Exercise {
  id: string;
  name: string;
  searchKey: string;
  type: ExerciseType;
  trackingMode: TrackingMode;
  equipment: Equipment;
  incrementKg: number;
  repMin: number;
  repMax: number;
  benchmark: Benchmark | null;
  archived: boolean;
  muscles: ExerciseMuscle[];
  /** Id of the latest revision (highest revision number). */
  currentRevisionId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExerciseInput {
  name: string;
  type: ExerciseType;
  trackingMode: TrackingMode;
  equipment: Equipment;
  incrementKg?: number;
  repMin?: number;
  repMax?: number;
  benchmark?: Benchmark | null;
  muscles: ReadonlyArray<ExerciseMuscle>;
}

export type ExerciseErrorCode = 'empty_name' | 'duplicate_name' | 'needs_primary_muscle' | 'benchmark_requires_barbell' | 'type_mode_mismatch' | 'bad_rep_range' | 'unknown_muscle' | 'not_found' | 'invalid_value';

export class ExerciseError extends Error {
  constructor(public readonly code: ExerciseErrorCode) {
    super(code);
    this.name = 'ExerciseError';
  }
}

interface Row {
  id: string;
  name: string;
  search_key: string;
  type: ExerciseType;
  tracking_mode: TrackingMode;
  equipment: Equipment;
  increment_kg: number;
  rep_min: number;
  rep_max: number;
  benchmark: Benchmark | null;
  archived: number;
  created_at: string;
  updated_at: string;
}

function validate(input: ExerciseInput): asserts input is ExerciseInput {
  if (!input.name.trim()) throw new ExerciseError('empty_name');
  if ((input.type === 'cardio') !== (input.trackingMode === 'cardio')) throw new ExerciseError('type_mode_mismatch');
  if (input.benchmark && !(input.equipment === 'barbell' && input.trackingMode === 'weighted')) throw new ExerciseError('benchmark_requires_barbell');
  for (const m of input.muscles) if (!(MUSCLE_KEYS as readonly string[]).includes(m.muscle)) throw new ExerciseError('unknown_muscle');
  if (input.type === 'resistance' && !input.muscles.some((m) => m.role === 'primary')) throw new ExerciseError('needs_primary_muscle');
  const repMin = input.repMin ?? POLICY.progression.defaultRepMin;
  const repMax = input.repMax ?? POLICY.progression.defaultRepMax;
  if (!(repMin >= 1 && repMax >= repMin)) throw new ExerciseError('bad_rep_range');
  // The same limits the backup validator applies, so every stored exercise can round-trip.
  for (const [col, v] of [['increment_kg', input.incrementKg], ['rep_min', repMin], ['rep_max', repMax]] as const) {
    if (v !== undefined && checkValue(v, columnSpec('exercise', col))) throw new ExerciseError('invalid_value');
  }
}

const musclesJson = (m: ReadonlyArray<ExerciseMuscle>) =>
  JSON.stringify([...m].sort((a, b) => a.muscle.localeCompare(b.muscle)).map((x) => [x.muscle, x.role]));

async function loadMuscles(db: DbExecutor, ids: string[]): Promise<Map<string, ExerciseMuscle[]>> {
  const out = new Map<string, ExerciseMuscle[]>();
  if (!ids.length) return out;
  const rows = await db.query<{ exercise_id: string; muscle: MuscleKey; role: MuscleRole }>(
    `SELECT exercise_id, muscle, role FROM exercise_muscle WHERE exercise_id IN (${ids.map(() => '?').join(',')}) ORDER BY role, muscle`,
    ids,
  );
  for (const r of rows) {
    const list = out.get(r.exercise_id) ?? [];
    list.push({ muscle: r.muscle, role: r.role });
    out.set(r.exercise_id, list);
  }
  return out;
}

async function loadCurrentRevisions(db: DbExecutor, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const rows = await db.query<{ exercise_id: string; id: string }>(
    `SELECT exercise_id, id FROM exercise_revision r WHERE exercise_id IN (${ids.map(() => '?').join(',')})
       AND revision = (SELECT MAX(revision) FROM exercise_revision WHERE exercise_id = r.exercise_id)`,
    ids,
  );
  for (const r of rows) out.set(r.exercise_id, r.id);
  return out;
}

async function hydrate(db: DbExecutor, rows: Row[]): Promise<Exercise[]> {
  const ids = rows.map((r) => r.id);
  const [muscles, revs] = await Promise.all([loadMuscles(db, ids), loadCurrentRevisions(db, ids)]);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    searchKey: r.search_key,
    type: r.type,
    trackingMode: r.tracking_mode,
    equipment: r.equipment,
    incrementKg: r.increment_kg,
    repMin: r.rep_min,
    repMax: r.rep_max,
    benchmark: r.benchmark,
    archived: r.archived === 1,
    muscles: muscles.get(r.id) ?? [],
    currentRevisionId: revs.get(r.id) ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

async function insertRevision(db: DbExecutor, exerciseId: string, revision: number, e: Pick<ExerciseInput, 'type' | 'trackingMode' | 'equipment' | 'benchmark' | 'muscles'>): Promise<string> {
  const id = newId();
  await db.run(
    `INSERT INTO exercise_revision (id, exercise_id, revision, type, tracking_mode, equipment, benchmark, muscles_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, exerciseId, revision, e.type, e.trackingMode, e.equipment, e.benchmark ?? null, musclesJson(e.muscles), nowIso()],
  );
  return id;
}

export const exerciseRepo = {
  async get(db: DbExecutor, id: string): Promise<Exercise | null> {
    const rows = await db.query<Row>('SELECT * FROM exercise WHERE id = ?', [id]);
    return rows[0] ? (await hydrate(db, rows))[0]! : null;
  },

  async list(db: DbExecutor, opts: { includeArchived?: boolean } = {}): Promise<Exercise[]> {
    const rows = await db.query<Row>(`SELECT * FROM exercise ${opts.includeArchived ? '' : 'WHERE archived = 0'} ORDER BY name COLLATE NOCASE`);
    return hydrate(db, rows);
  },

  /** Case/script-insensitive substring search on the normalized key. */
  async search(db: DbExecutor, query: string, opts: { includeArchived?: boolean } = {}): Promise<Exercise[]> {
    const key = normalizeSearchKey(query);
    if (!key) return exerciseRepo.list(db, opts);
    const rows = await db.query<Row>(
      `SELECT * FROM exercise WHERE search_key LIKE ? ESCAPE '\\' ${opts.includeArchived ? '' : 'AND archived = 0'} ORDER BY (search_key LIKE ?) DESC, name COLLATE NOCASE`,
      [`%${key.replace(/[%_\\]/g, (c) => '\\' + c)}%`, `${key.replace(/[%_\\]/g, (c) => '\\' + c)}%`],
    );
    return hydrate(db, rows);
  },

  /** Exact-match lookup on the normalized key (duplicate detection). */
  async findByName(db: DbExecutor, name: string): Promise<Exercise | null> {
    const rows = await db.query<Row>('SELECT * FROM exercise WHERE search_key = ?', [normalizeSearchKey(name)]);
    return rows[0] ? (await hydrate(db, rows))[0]! : null;
  },

  async create(db: DbExecutor, input: ExerciseInput): Promise<Exercise> {
    validate(input);
    return db.tx(async (t) => {
      if (await exerciseRepo.findByName(t, input.name)) throw new ExerciseError('duplicate_name');
      const id = newId();
      const ts = nowIso();
      await t.run(
        `INSERT INTO exercise (id, name, search_key, type, tracking_mode, equipment, increment_kg, rep_min, rep_max, benchmark, archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [
          id,
          input.name.trim(),
          normalizeSearchKey(input.name),
          input.type,
          input.trackingMode,
          input.equipment,
          input.incrementKg ?? POLICY.equipmentIncrementKg[input.equipment],
          input.repMin ?? POLICY.progression.defaultRepMin,
          input.repMax ?? POLICY.progression.defaultRepMax,
          input.benchmark ?? null,
          ts,
          ts,
        ],
      );
      for (const m of input.muscles) await t.run('INSERT INTO exercise_muscle (exercise_id, muscle, role) VALUES (?, ?, ?)', [id, m.muscle, m.role]);
      await insertRevision(t, id, 1, input);
      return (await exerciseRepo.get(t, id))!;
    });
  },

  /**
   * Edits an exercise. Changing anything that affects how history is read
   * (type, mode, equipment, benchmark, muscles) writes a new revision in the
   * same transaction; past workouts keep pointing at their old revision.
   */
  async update(db: DbExecutor, id: string, patch: Partial<ExerciseInput>): Promise<Exercise> {
    return db.tx(async (t) => {
      const cur = await exerciseRepo.get(t, id);
      if (!cur) throw new ExerciseError('not_found');
      const next: ExerciseInput = {
        name: patch.name ?? cur.name,
        type: patch.type ?? cur.type,
        trackingMode: patch.trackingMode ?? cur.trackingMode,
        equipment: patch.equipment ?? cur.equipment,
        incrementKg: patch.incrementKg ?? cur.incrementKg,
        repMin: patch.repMin ?? cur.repMin,
        repMax: patch.repMax ?? cur.repMax,
        benchmark: patch.benchmark === undefined ? cur.benchmark : patch.benchmark,
        muscles: patch.muscles ?? cur.muscles,
      };
      validate(next);
      const dup = await exerciseRepo.findByName(t, next.name);
      if (dup && dup.id !== id) throw new ExerciseError('duplicate_name');

      await t.run(
        `UPDATE exercise SET name = ?, search_key = ?, type = ?, tracking_mode = ?, equipment = ?, increment_kg = ?, rep_min = ?, rep_max = ?, benchmark = ?, updated_at = ? WHERE id = ?`,
        [next.name.trim(), normalizeSearchKey(next.name), next.type, next.trackingMode, next.equipment, next.incrementKg!, next.repMin!, next.repMax!, next.benchmark ?? null, nowIso(), id],
      );
      if (patch.muscles) {
        await t.run('DELETE FROM exercise_muscle WHERE exercise_id = ?', [id]);
        for (const m of next.muscles) await t.run('INSERT INTO exercise_muscle (exercise_id, muscle, role) VALUES (?, ?, ?)', [id, m.muscle, m.role]);
      }
      const historyChanged =
        next.type !== cur.type ||
        next.trackingMode !== cur.trackingMode ||
        next.equipment !== cur.equipment ||
        (next.benchmark ?? null) !== cur.benchmark ||
        musclesJson(next.muscles) !== musclesJson(cur.muscles);
      if (historyChanged) {
        const max = (await t.query<{ m: number }>('SELECT MAX(revision) AS m FROM exercise_revision WHERE exercise_id = ?', [id]))[0]?.m ?? 0;
        await insertRevision(t, id, max + 1, next);
      }
      return (await exerciseRepo.get(t, id))!;
    });
  },

  async setArchived(db: DbExecutor, id: string, archived: boolean): Promise<void> {
    await db.run('UPDATE exercise SET archived = ?, updated_at = ? WHERE id = ?', [archived ? 1 : 0, nowIso(), id]);
  },

  /** Deletes an exercise that has never been used in a workout; otherwise archive it. */
  async deleteUnused(db: DbExecutor, id: string): Promise<boolean> {
    return db.tx(async (t) => {
      const used = (await t.query<{ n: number }>('SELECT COUNT(*) AS n FROM workout_exercise WHERE exercise_id = ?', [id]))[0]?.n ?? 0;
      if (used > 0) return false;
      await t.run('DELETE FROM exercise WHERE id = ?', [id]);
      return true;
    });
  },

  async revisionCount(db: DbExecutor, id: string): Promise<number> {
    return (await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM exercise_revision WHERE exercise_id = ?', [id]))[0]?.n ?? 0;
  },
};
