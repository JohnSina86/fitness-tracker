import { POLICY } from './policy';
import type { TrackingMode } from './types';

export interface ExerciseSpec {
  mode: TrackingMode;
  /** Load step for this exercise (per hand for `per_hand`). */
  incrementKg: number;
  repMin: number;
  repMax: number;
}

/** A completed working set from the last session of this exercise. */
export interface WorkingSet {
  reps: number | null;
  /** Meaning depends on mode: total load, per-hand load, added kg (bodyweight) or assistance kg. */
  loadKg: number | null;
  seconds: number | null;
  rpe: number | null;
}

export type SuggestionRule =
  | 'missed_reps_reduce'
  | 'top_of_range_increase'
  | 'easy_increase'
  | 'easy_add_rep'
  | 'hard_repeat'
  | 'add_rep'
  | 'hold_increase'
  | 'hold_repeat';

export interface Suggestion {
  loadKg?: number;
  reps?: number;
  seconds?: number;
  rule: SuggestionRule;
}

const snapDown = (v: number, inc: number) => Math.max(0, Math.floor(v / inc + 1e-9) * inc);
const snapNearest = (v: number, inc: number) => Math.max(0, Math.round(v / inc) * inc);
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Deterministic next-session suggestion from the last session's working sets.
 * Rules are evaluated in order; the first match wins (so "missed reps" beats "low RPE").
 * Suggestions are planned values the user can override.
 */
export function suggestNext(spec: ExerciseSpec, lastWorkingSets: WorkingSet[]): Suggestion | null {
  if (spec.mode === 'cardio') return null;
  const P = POLICY.progression;
  const inc = spec.incrementKg > 0 ? spec.incrementKg : POLICY.equipmentIncrementKg.other;

  // A recorded 0 is a failed attempt and counts; only null (not performed) is skipped.
  if (spec.mode === 'hold') {
    const sets = lastWorkingSets.filter((s) => s.seconds !== null);
    if (!sets.length) return null;
    const last = sets[sets.length - 1]!;
    const maxRpe = Math.max(...sets.map((s) => s.rpe ?? P.assumedRpe));
    const best = Math.max(...sets.map((s) => s.seconds as number));
    if (sets.some((s) => (s.seconds as number) === 0)) {
      return { seconds: Math.max(P.holdIncrementSec, best - P.holdIncrementSec), rule: 'hold_repeat' };
    }
    return maxRpe <= P.rpeTopOfRangeMax
      ? { seconds: last.seconds! + P.holdIncrementSec, rule: 'hold_increase' }
      : { seconds: last.seconds!, rule: 'hold_repeat' };
  }

  const sets = lastWorkingSets.filter((s) => s.reps !== null);
  if (!sets.length) return null;
  const last = sets[sets.length - 1]!;
  // What was actually lifted (may be off the increment grid after an override).
  // Rules that repeat or only change reps keep it; only load changes snap to the grid.
  const actual = last.loadKg ?? 0;
  const load = snapNearest(actual, inc);
  const maxRpe = Math.max(...sets.map((s) => s.rpe ?? P.assumedRpe));
  const minReps = Math.min(...sets.map((s) => s.reps as number));
  const allAtTop = sets.every((s) => (s.reps as number) >= spec.repMax);

  // "Harder" and "easier" depend on mode: assistance kg runs the other way.
  const harder = (l: number) => (spec.mode === 'assisted' ? Math.max(0, round2(l - inc)) : round2(l + inc));
  // The reduction is taken from the ACTUAL load and only the result is rounded
  // (21.5 kg − max(2.5, 5 %) = 19 → 17.5, never 22.5 − 2.5 = 20).
  const easier = (l: number) => {
    const step = Math.max(inc, l * P.reduceFraction);
    return spec.mode === 'assisted' ? round2(snapNearest(l + step, inc)) : round2(snapDown(l - step, inc));
  };

  // 1. Missed the bottom of the range → reduce.
  if (minReps < spec.repMin) {
    return { loadKg: easier(actual), reps: spec.repMin, rule: 'missed_reps_reduce' };
  }
  // 2. Every set at the top of the range and not grinding → step load, reset reps.
  if (allAtTop && maxRpe <= P.rpeTopOfRangeMax) {
    return { loadKg: harder(load), reps: spec.repMin, rule: 'top_of_range_increase' };
  }
  // 3. Easy → more load (weighted) or one more rep (bodyweight, until the range tops out).
  if (maxRpe <= P.rpeEasy) {
    if (spec.mode === 'bodyweight' && last.reps! < spec.repMax) {
      return { loadKg: actual, reps: last.reps! + 1, rule: 'easy_add_rep' };
    }
    return { loadKg: harder(load), reps: last.reps!, rule: 'easy_increase' };
  }
  // 4. Hard → repeat.
  if (maxRpe >= P.rpeHard) {
    return { loadKg: actual, reps: last.reps!, rule: 'hard_repeat' };
  }
  // 5. Otherwise one more rep, capped at the top of the range.
  return { loadKg: actual, reps: Math.min(spec.repMax, last.reps! + 1), rule: 'add_rep' };
}
