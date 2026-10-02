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

/** Best estimate across many sets; a tested max beats a formula estimate of equal value. */
export function bestOneRm(sets: SetForEstimate[]): (OneRmEstimate & { setIndex: number }) | null {
  let best: (OneRmEstimate & { setIndex: number }) | null = null;
  sets.forEach((s, i) => {
    const e = estimateOneRm(s);
    if (!e) return;
    if (!best || e.value > best.value || (e.value === best.value && e.kind === 'tested')) {
      best = { ...e, setIndex: i };
    }
  });
  return best;
}
