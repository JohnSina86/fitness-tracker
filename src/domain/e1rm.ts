import { POLICY } from './policy';

export interface SetForEstimate {
  loadKg: number;
  reps: number;
  /** 6–10 in 0.5 steps; RIR = 10 − RPE. */
  rpe: number;
}

export interface OneRmEstimate {
  value: number;
  /** A completed single at RPE 10 is a tested max; everything else is a formula estimate. */
  kind: 'tested' | 'estimated';
}

/**
 * RPE-adjusted Epley: e1RM = w · (1 + (reps + RIR) / 30).
 * Returns null when the set is not usable for estimation.
 */
export function estimateOneRm(set: SetForEstimate): OneRmEstimate | null {
  const { loadKg, reps, rpe } = set;
  if (!(loadKg > 0) || !Number.isInteger(reps) || reps < 1) return null;
  if (!(rpe >= POLICY.e1rm.minRpe && rpe <= 10)) return null;
  if (reps === 1 && rpe === 10) return { value: loadKg, kind: 'tested' };
  const rir = 10 - rpe;
  const effectiveReps = reps + rir;
  if (effectiveReps > POLICY.e1rm.maxEffectiveReps) return null;
  return { value: loadKg * (1 + effectiveReps / 30), kind: 'estimated' };
}

/**
 * The one selection rule used everywhere (per entry, per month, per trend point):
 * a tested single is ground truth and beats any formula estimate, even a higher
 * one; within the same kind the higher value wins.
 */
export function isBetterEstimate(candidate: OneRmEstimate, current: OneRmEstimate | null): boolean {
  if (!current) return true;
  const rank = (e: OneRmEstimate) => (e.kind === 'tested' ? 1 : 0);
  return rank(candidate) > rank(current) || (rank(candidate) === rank(current) && candidate.value > current.value);
}

/** Best estimate across many sets under `isBetterEstimate`, with the index of the source set. */
export function bestOneRm(sets: SetForEstimate[]): (OneRmEstimate & { setIndex: number }) | null {
  let best: (OneRmEstimate & { setIndex: number }) | null = null;
  sets.forEach((s, i) => {
    const e = estimateOneRm(s);
    if (!e) return;
    if (isBetterEstimate(e, best)) best = { ...e, setIndex: i };
  });
  return best;
}
