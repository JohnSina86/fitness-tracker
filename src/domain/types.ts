/** Shared domain types. No runtime dependencies. */

export type Sex = 'M' | 'F';
export type Calendar = 'gregorian' | 'jalali';
export type Language = 'en' | 'fa';

/** A local calendar date as ISO `YYYY-MM-DD` (always Gregorian for storage). */
export type LocalDate = string;

export type Benchmark = 'squat' | 'bench' | 'deadlift' | 'ohp';
export const BENCHMARKS: readonly Benchmark[] = ['squat', 'bench', 'deadlift', 'ohp'];

export type ExerciseType = 'resistance' | 'cardio';
export type TrackingMode = 'weighted' | 'per_hand' | 'bodyweight' | 'assisted' | 'hold' | 'cardio';
export type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'other';
export type SetType = 'warmup' | 'working' | 'drop' | 'backoff';
export type MuscleRole = 'primary' | 'secondary';

export const MUSCLE_KEYS = [
  'chest',
  'delts_front',
  'delts_side',
  'delts_rear',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'obliques',
  'traps',
  'lats',
  'lower_back',
  'glutes',
  'quads',
  'hamstrings',
  'adductors',
  'calves',
] as const;
export type MuscleKey = (typeof MUSCLE_KEYS)[number];

/** Muscles whose exercises default to the "lower body" load increment. */
export const LOWER_BODY_MUSCLES: ReadonlySet<MuscleKey> = new Set<MuscleKey>([
  'glutes',
  'quads',
  'hamstrings',
  'adductors',
  'calves',
  'lower_back',
]);

/**
 * A score component. Missing data is represented explicitly and never as 0.
 * `coverage` is 0..1 and says how much of the possible input was present.
 */
export type Component =
  | { status: 'available'; value: number; coverage: number }
  | { status: 'insufficient_data'; reasons: string[] };

export const insufficient = (...reasons: string[]): Component => ({
  status: 'insufficient_data',
  reasons,
});

export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
