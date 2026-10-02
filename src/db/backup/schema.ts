/**
 * Column schema used to validate a backup file before anything touches the
 * database. It deliberately duplicates the migration's shape: validation must
 * not depend on the live schema. Keep it in sync when adding a migration.
 */
export type ColType = 'text' | 'int' | 'real';

export interface ColumnSpec {
  type: ColType;
  nullable?: boolean;
  /** Allowed values for enum-like columns. */
  enum?: readonly string[];
  /** Inclusive numeric range. */
  range?: readonly [number, number];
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

/** In foreign-key order: parents before children. Deletion runs in reverse. */
export const BACKUP_TABLES: readonly TableSpec[] = [
  {
    name: 'profile',
    pk: ['id'],
    columns: {
      id: { type: 'int', range: [1, 1] },
      name: ts,
      dob: ts,
      height_cm: { type: 'real', range: [100, 250] },
      sex: { type: 'text', enum: ['M', 'F'] },
      language: { type: 'text', enum: ['en', 'fa'] },
      report_calendar: { type: 'text', enum: ['gregorian', 'jalali'] },
      training_score_bias: { type: 'real', range: [0, 1] },
      cardio_target_weekly: { type: 'real', range: [1, 100000] },
      notify_time: ts,
      notify_enabled: { type: 'int', range: [0, 1] },
      reduced_motion: { type: 'int', range: [0, 1] },
      tutorial_seen: { type: 'int', range: [0, 1] },
      created_local_date: ts,
      created_at: ts,
      updated_at: ts,
    },
  },
  {
    name: 'resting_hr',
    pk: ['effective_date'],
    columns: { effective_date: ts, bpm: { type: 'int', range: [25, 150] }, created_at: ts, updated_at: ts },
  },
  {
    name: 'checkin',
    pk: ['local_date'],
    columns: {
      local_date: ts,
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
      type: { type: 'text', enum: ['resistance', 'cardio'] },
      tracking_mode: { type: 'text', enum: ['weighted', 'per_hand', 'bodyweight', 'assisted', 'hold', 'cardio'] },
      equipment: { type: 'text', enum: ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'other'] },
      increment_kg: { type: 'real', range: [0, 1000] },
      rep_min: { type: 'int', range: [1, 1000] },
      rep_max: { type: 'int', range: [1, 1000] },
      benchmark: { type: 'text', nullable: true, enum: ['squat', 'bench', 'deadlift', 'ohp'] },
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
      type: ts,
      tracking_mode: ts,
      equipment: ts,
      benchmark: { type: 'text', nullable: true },
      muscles_json: ts,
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
      local_date: ts,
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
      rpe: { type: 'real', nullable: true, range: [6, 10] },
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
      planned_duration_min: { type: 'real', nullable: true, range: [0, 100000] },
      duration_min: { type: 'real', nullable: true, range: [0, 100000] },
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
    columns: { id: ts, calendar: { type: 'text', enum: ['gregorian', 'jalali'] }, start_date: ts, end_date: { type: 'text', nullable: true }, created_at: ts },
  },
  {
    name: 'report',
    pk: ['id'],
    columns: {
      id: ts,
      series_id: ts,
      calendar: { type: 'text', enum: ['gregorian', 'jalali'] },
      period_key: ts,
      period_start: ts,
      period_end: ts,
      state: { type: 'text', enum: ['insufficient', 'complete', 'stale'] },
      calc_version: { type: 'int', range: [1, 1000] },
      rules_key: ts,
      inputs_json: ts,
      source_fingerprint: ts,
      results_json: ts,
      computed_at: ts,
      created_at: ts,
      updated_at: ts,
    },
    fks: { series_id: 'report_series' },
  },
  {
    name: 'report_revision',
    pk: ['id'],
    columns: { id: ts, report_id: ts, calc_version: { type: 'int', range: [1, 1000] }, rules_key: ts, inputs_json: ts, source_fingerprint: ts, results_json: ts, computed_at: ts, created_at: ts },
    fks: { report_id: 'report' },
  },
];

export const BACKUP_FORMAT = 'fittrack-backup';
export const BACKUP_FORMAT_ENCRYPTED = 'fittrack-backup-encrypted';
export const BACKUP_VERSION = 1;
/** Hard cap on an import file, before parsing. */
export const BACKUP_MAX_BYTES = 50 * 1024 * 1024;
