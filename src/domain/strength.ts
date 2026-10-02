import { isBetterEstimate } from './e1rm';
import { POLICY } from './policy';
import { BENCHMARKS, clamp, insufficient, type Benchmark, type Component, type LocalDate } from './types';

/** Where a lift estimate came from, so the report can show (and the user can exclude) the set. */
export interface LiftSource {
  workoutId: string;
  setId: string;
  date: LocalDate;
  loadKg: number;
  reps: number;
  rpe: number;
}

export interface LiftEstimate {
  benchmark: Benchmark;
  e1rm: number;
  kind: 'tested' | 'estimated';
  source?: LiftSource;
}

export interface BodyweightEstimate {
  value: number;
  confidence: 'normal' | 'low';
  source: 'month_mean' | 'recent_fallback';
  weighIns: number;
}

/**
 * Month bodyweight: mean of in-month weigh-ins. Fewer than the policy minimum
 * is low confidence; none at all falls back to the latest prior weigh-in
 * (also low confidence); nothing → null and the ratio is unavailable.
 */
export function monthBodyweight(inMonthWeighIns: number[], recentFallback: number | null): BodyweightEstimate | null {
  const valid = inMonthWeighIns.filter((w) => Number.isFinite(w) && w > 0);
  if (valid.length > 0) {
    const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
    return {
      value: mean,
      confidence: valid.length >= POLICY.bodyweight.normalConfidenceMinWeighIns ? 'normal' : 'low',
      source: 'month_mean',
      weighIns: valid.length,
    };
  }
  if (recentFallback !== null && recentFallback > 0) {
    return { value: recentFallback, confidence: 'low', source: 'recent_fallback', weighIns: 0 };
  }
  return null;
}

export interface LiftResult extends LiftEstimate {
  target: number;
  /** e1RM ÷ bodyweight; null without a bodyweight. */
  ratio: number | null;
  /** 0–100 against the app target; null without a bodyweight (or when the month is not eligible). */
  index: number | null;
}

export interface StrengthResult {
  component: Component;
  lifts: LiftResult[];
  bodyweight: BodyweightEstimate | null;
}

export function liftIndex(ratio: number, target: number): number {
  return clamp((100 * ratio) / target, 0, 100);
}

/**
 * Strength index = mean of per-lift indices over the benchmark lifts trained,
 * against the targets the report retained (never read from current policy, so
 * a recompute under old rules gives old numbers). Needs ≥ POLICY.minBenchmarkLifts
 * lifts and a bodyweight; otherwise insufficient data (never 0). Raw e1RMs are
 * returned regardless so the UI can always show them.
 */
export function strengthComponent(input: {
  lifts: LiftEstimate[];
  bodyweight: BodyweightEstimate | null;
  targets: Record<Benchmark, number>;
}): StrengthResult {
  const { targets } = input;
  const bw = input.bodyweight;

  // One entry per benchmark under the shared ranking (tested beats estimated, then higher value).
  const best = new Map<Benchmark, LiftEstimate>();
  for (const l of input.lifts) {
    if (!(l.e1rm > 0)) continue;
    const cur = best.get(l.benchmark) ?? null;
    if (isBetterEstimate({ value: l.e1rm, kind: l.kind }, cur && { value: cur.e1rm, kind: cur.kind })) best.set(l.benchmark, l);
  }

  const lifts: LiftResult[] = BENCHMARKS.filter((b) => best.has(b)).map((b) => {
    const l = best.get(b)!;
    const target = targets[b];
    const ratio = bw ? l.e1rm / bw.value : null;
    return { ...l, target, ratio, index: ratio === null ? null : liftIndex(ratio, target) };
  });

  const reasons: string[] = [];
  if (lifts.length < POLICY.minBenchmarkLifts) reasons.push('too_few_benchmark_lifts');
  if (!bw) reasons.push('no_bodyweight');
  if (reasons.length) return { component: insufficient(...reasons), lifts, bodyweight: bw };

  const mean = lifts.reduce((a, l) => a + (l.index ?? 0), 0) / lifts.length;
  return {
    component: { status: 'available', value: clamp(mean, 0, 100), coverage: lifts.length / BENCHMARKS.length },
    lifts,
    bodyweight: bw,
  };
}
