/**
 * Column schema used to validate a backup file before anything touches the
 * database. It deliberately duplicates the migration's shape: validation must
 * not depend on the live schema. Keep it in sync when adding a migration.
 */
import { MUSCLE_KEYS } from '@/domain/types';

export type ColType = 'text' | 'int' | 'real';

export interface ColumnSpec {
  type: ColType;
  nullable?: boolean;
  /** Allowed values for enum-like columns. */
  enum?: readonly string[];
  /** Inclusive numeric range. */
  range?: readonly [number, number];
  /** Numbers must be a multiple of this (e.g. RPE in 0.5 steps). */
  step?: number;
  /** Text must be a real local date `YYYY-MM-DD`. */
  date?: boolean;
  /** Text must be a clock time `HH:mm`, hours 00–23. */
  time?: boolean;
  /** Text must parse as JSON of this shape. */
  json?: 'muscles' | 'object';
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MUSCLE_SET: ReadonlySet<string> = new Set(MUSCLE_KEYS);

function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function jsonProblem(text: string, shape: NonNullable<ColumnSpec['json']>): string | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return 'is not valid JSON';
  }
  if (shape === 'object') return v && typeof v === 'object' && !Array.isArray(v) ? null : 'must be a JSON object';
  if (!Array.isArray(v)) return 'must be a JSON array of [muscle, role]';
  for (const item of v) {
    if (!Array.isArray(item) || item.length !== 2) return 'must be a JSON array of [muscle, role]';
    const [muscle, role] = item as unknown[];
    if (typeof muscle !== 'string' || !MUSCLE_SET.has(muscle)) return `has unknown muscle ${String(muscle)}`;
    if (role !== 'primary' && role !== 'secondary') return `has unknown role ${String(role)}`;
  }
  return null;
}

/**
 * Checks one value against a column spec. Shared by backup validation and the
 * repositories, so a value the app accepts is always one its backups accept.
 */
export function checkValue(v: unknown, spec: ColumnSpec): string | null {
  if (v === null || v === undefined) return spec.nullable ? null : 'is null';
  if (spec.type === 'text') {
    if (typeof v !== 'string') return 'must be text';
    if (spec.enum && !spec.enum.includes(v)) return `must be one of ${spec.enum.join('|')}`;
    if (spec.date && !isRealDate(v)) return 'must be a date YYYY-MM-DD';
    if (spec.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return 'must be a time HH:mm';
    if (spec.json) return jsonProblem(v, spec.json);
    return null;
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'must be a number';
  if (spec.type === 'int' && !Number.isInteger(v)) return 'must be an integer';
  if (spec.range && (v < spec.range[0] || v > spec.range[1])) return `must be within ${spec.range[0]}..${spec.range[1]}`;
  if (spec.step && Math.abs(v / spec.step - Math.round(v / spec.step)) > 1e-9) return `must be a multiple of ${spec.step}`;
  return null;
}

/** The spec of one column, for repositories that validate before writing. */
export function columnSpec(table: string, column: string): ColumnSpec {
  const spec = BACKUP_TABLES.find((t) => t.name === table)?.columns[column];
  if (!spec) throw new Error(`No backup column spec for ${table}.${column}`);
  return spec;
}

export interface TableSpec {
  name: string;
  /** Primary-key column(s). */
  pk: readonly string[];
  columns: Record<string, ColumnSpec>;
  /** column → referenced table (its first pk column). */
  fks?: Record<string, string>;
}

const ts = { type: 'text' } as const;
const date = { type: 'text', date: true } as const;
const EXERCISE_TYPES = ['resistance', 'cardio'] as const;
const TRACKING_MODES = ['weighted', 'per_hand', 'bodyweight', 'assisted', 'hold', 'cardio'] as const;
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'other'] as const;
const BENCHMARK_ENUM = ['squat', 'bench', 'deadlift', 'ohp'] as const;

/** In foreign-key order: parents before children. Deletion runs in reverse. */
export const BACKUP_TABLES: readonly TableSpec[] = [
  {
    name: 'profile',
    pk: ['id'],
    columns: {
      id: { type: 'int', range: [1, 1] },
      name: ts,
      dob: date,
      height_cm: { type: 'real', range: [100, 250] },
      sex: { type: 'text', enum: ['M', 'F'] },
      language: { type: 'text', enum: ['en', 'fa'] },
      report_calendar: { type: 'text', enum: ['gregorian', 'jalali'] },
      training_score_bias: { type: 'real', range: [0, 1] },
      cardio_target_weekly: { type: 'real', range: [1, 100000] },
      notify_time: { type: 'text', time: true },
      notify_enabled: { type: 'int', range: [0, 1] },
      reduced_motion: { type: 'int', range: [0, 1] },
      tutorial_seen: { type: 'int', range: [0, 1] },
      created_local_date: date,
      created_at: ts,
      updated_at: ts,
    },
  },
  {
    name: 'resting_hr',
    pk: ['effective_date'],
    columns: { effective_date: date, bpm: { type: 'int', range: [25, 150] }, created_at: ts, updated_at: ts },
  },
  {
    name: 'checkin',
    pk: ['local_date'],
    columns: {
      local_date: date,
      sleep_h: { type: 'real', nullable: true, range: [0, 24] },
      nap_h: { type: 'real', nullable: true, range: [0, 12] },
      water_l: { type: 'real', nullable: true, range: [0, 15] },
      weight_kg: { type: 'real', nullable: true, range: [20, 400] },
      stress: { type: 'int', nullable: true, range: [1, 10] },
      intake: { type: 'int', nullable: true, range: [1, 10] },
      created_at: ts,
      updated_at: ts,
    },
  },
  {
    name: 'exercise',
    pk: ['id'],
    columns: {
      id: ts,
      name: ts,
      search_key: ts,
      type: { type: 'text', enum: EXERCISE_TYPES },
      tracking_mode: { type: 'text', enum: TRACKING_MODES },
      equipment: { type: 'text', enum: EQUIPMENT },
      increment_kg: { type: 'real', range: [0, 1000] },
      rep_min: { type: 'int', range: [1, 1000] },
      rep_max: { type: 'int', range: [1, 1000] },
      benchmark: { type: 'text', nullable: true, enum: BENCHMARK_ENUM },
      archived: { type: 'int', range: [0, 1] },
      created_at: ts,
      updated_at: ts,
    },
  },
  {
    name: 'exercise_muscle',
    pk: ['exercise_id', 'muscle'],
    columns: { exercise_id: ts, muscle: ts, role: { type: 'text', enum: ['primary', 'secondary'] } },
    fks: { exercise_id: 'exercise' },
  },
  {
    name: 'exercise_revision',
    pk: ['id'],
    columns: {
      id: ts,
      exercise_id: ts,
      revision: { type: 'int', range: [1, 1_000_000] },
      type: { type: 'text', enum: EXERCISE_TYPES },
      tracking_mode: { type: 'text', enum: TRACKING_MODES },
      equipment: { type: 'text', enum: EQUIPMENT },
      benchmark: { type: 'text', nullable: true, enum: BENCHMARK_ENUM },
      muscles_json: { type: 'text', json: 'muscles' },
      created_at: ts,
    },
    fks: { exercise_id: 'exercise' },
  },
  {
    name: 'workout',
    pk: ['id'],
    columns: {
      id: ts,
      status: { type: 'text', enum: ['draft', 'completed'] },
      started_at: ts,
      completed_at: { type: 'text', nullable: true },
      local_date: date,
      tz_name: ts,
      source_workout_id: { type: 'text', nullable: true },
      notes: { type: 'text', nullable: true },
      created_at: ts,
      updated_at: ts,
    },
    fks: { source_workout_id: 'workout' },
  },
  {
    name: 'workout_exercise',
    pk: ['id'],
    columns: { id: ts, workout_id: ts, position: { type: 'int', range: [0, 10000] }, exercise_id: ts, exercise_revision_id: ts, created_at: ts, updated_at: ts },
    fks: { workout_id: 'workout', exercise_id: 'exercise', exercise_revision_id: 'exercise_revision' },
  },
  {
    name: 'set_entry',
    pk: ['id'],
    columns: {
      id: ts,
      workout_exercise_id: ts,
      position: { type: 'int', range: [0, 10000] },
      set_type: { type: 'text', enum: ['warmup', 'working', 'drop', 'backoff'] },
      planned_reps: { type: 'int', nullable: true, range: [0, 10000] },
      planned_load_kg: { type: 'real', nullable: true, range: [0, 10000] },
      planned_seconds: { type: 'int', nullable: true, range: [0, 100000] },
      reps: { type: 'int', nullable: true, range: [0, 10000] },
      load_kg: { type: 'real', nullable: true, range: [0, 10000] },
      seconds: { type: 'int', nullable: true, range: [0, 100000] },
      rpe: { type: 'real', nullable: true, range: [6, 10], step: 0.5 },
      excluded_from_estimates: { type: 'int', range: [0, 1] },
      created_at: ts,
      updated_at: ts,
    },
    fks: { workout_exercise_id: 'workout_exercise' },
  },
  {
    name: 'cardio_entry',
    pk: ['id'],
    columns: {
      id: ts,
      workout_exercise_id: ts,
      // Strictly positive, as the database CHECK requires (half a minute is the smallest step the input offers).
      planned_duration_min: { type: 'real', nullable: true, range: [0.5, 100000] },
      duration_min: { type: 'real', nullable: true, range: [0.5, 100000] },
      avg_hr: { type: 'int', nullable: true, range: [30, 250] },
      hr_flag: { type: 'int', range: [0, 1] },
      created_at: ts,
      updated_at: ts,
    },
    fks: { workout_exercise_id: 'workout_exercise' },
  },
  {
    name: 'report_series',
    pk: ['id'],
    columns: { id: ts, calendar: { type: 'text', enum: ['gregorian', 'jalali'] }, start_date: date, end_date: { type: 'text', nullable: true, date: true }, created_at: ts },
  },
  {
    name: 'report',
    pk: ['id'],
    columns: {
      id: ts,
      series_id: ts,
      calendar: { type: 'text', enum: ['gregorian', 'jalali'] },
      period_key: ts,
      period_start: date,
      period_end: date,
      state: { type: 'text', enum: ['insufficient', 'complete', 'stale'] },
      calc_version: { type: 'int', range: [1, 1000] },
      rules_key: ts,
      inputs_json: { type: 'text', json: 'object' },
      source_fingerprint: ts,
      results_json: { type: 'text', json: 'object' },
      computed_at: ts,
      created_at: ts,
      updated_at: ts,
    },
    fks: { series_id: 'report_series' },
  },
  {
    name: 'report_revision',
    pk: ['id'],
    columns: { id: ts, report_id: ts, calc_version: { type: 'int', range: [1, 1000] }, rules_key: ts, inputs_json: { type: 'text', json: 'object' }, source_fingerprint: ts, results_json: { type: 'text', json: 'object' }, computed_at: ts, created_at: ts },
    fks: { report_id: 'report' },
  },
];

export const BACKUP_FORMAT = 'fittrack-backup';
export const BACKUP_FORMAT_ENCRYPTED = 'fittrack-backup-encrypted';
export const BACKUP_VERSION = 1;
/** Hard cap on an import file, before parsing. */
export const BACKUP_MAX_BYTES = 50 * 1024 * 1024;
