import type { SetType, TrackingMode } from './types';

/**
 * The performed-entry predicate, defined once. Used by workout completion,
 * eligibility, estimates, body state and import validation.
 * A recorded 0 (reps/seconds) is a failed attempt and still counts as performed;
 * only null means "not performed". Planned-only rows are never performed.
 */
export interface SetLike {
  setType: SetType;
  reps: number | null;
  loadKg: number | null;
  seconds: number | null;
}

export function isPerformedSet(mode: TrackingMode, s: SetLike): boolean {
  if (s.setType !== 'working') return false;
  switch (mode) {
    case 'hold':
      return s.seconds !== null;
    case 'cardio':
      return false;
    default:
      return s.reps !== null && s.loadKg !== null;
  }
}

export function isPerformedCardio(c: { durationMin: number | null }): boolean {
  return c.durationMin !== null;
}

/**
 * The same predicate as SQL, for joins over workout_exercise `we`,
 * exercise_revision `r`, set_entry `s` (working sets, LEFT JOIN) and
 * cardio_entry `c` (LEFT JOIN).
 */
export const PERFORMED_SQL = `(
  (r.tracking_mode = 'hold' AND s.set_type = 'working' AND s.seconds IS NOT NULL)
  OR (r.tracking_mode IN ('weighted','per_hand','bodyweight','assisted') AND s.set_type = 'working' AND s.reps IS NOT NULL AND s.load_kg IS NOT NULL)
  OR (r.tracking_mode = 'cardio' AND c.duration_min IS NOT NULL)
)`;
