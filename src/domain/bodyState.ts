import { diffDays } from './calendar';
import { POLICY } from './policy';
import { clamp, MUSCLE_KEYS, type LocalDate, type MuscleKey, type MuscleRole } from './types';

/**
 * What the hero body shows. Every value here is "recent logged activity" and
 * self-reported sleep/stress — never recovery or readiness. Effects switch off
 * below the minimum observations rather than drawing conclusions from sparse data.
 */
export interface TrainedEntry {
  /** Workout date. */
  date: LocalDate;
  /** Performed working sets in this entry. */
  sets: number;
  muscles: ReadonlyArray<readonly [MuscleKey, MuscleRole]>;
}

export interface MuscleState {
  effectiveSets: number;
  /** 0–1 against a fixed reference (POLICY.bodyState.fullBrightnessSets), not relative to other muscles. */
  brightness: number;
  lastTrained: LocalDate | null;
}

export function muscleLoad(entries: TrainedEntry[], today: LocalDate): Record<MuscleKey, MuscleState> {
  const P = POLICY.bodyState;
  const out = Object.fromEntries(MUSCLE_KEYS.map((k) => [k, { effectiveSets: 0, brightness: 0, lastTrained: null }])) as Record<MuscleKey, MuscleState>;
  for (const e of entries) {
    const age = diffDays(e.date, today);
    if (age < 0 || age >= P.windowDays) continue;
    const decay = Math.exp(-age / P.decayDays);
    for (const [muscle, role] of e.muscles) {
      const m = out[muscle];
      m.effectiveSets += e.sets * (role === 'primary' ? 1 : P.secondaryWeight) * decay;
      if (m.lastTrained === null || e.date > m.lastTrained) m.lastTrained = e.date;
    }
  }
  for (const k of MUSCLE_KEYS) out[k].brightness = clamp(out[k].effectiveSets / P.fullBrightnessSets, 0, 1);
  return out;
}

export interface SleepNight {
  date: LocalDate;
  sleepH: number | null;
}

export type SleepEffect =
  | { available: false; nights: number; needed: number }
  | { available: true; nights: number; meanHours: number; deficitHours: number; sd: number; intensity: number };

/** Trailing-window sleep: deficit vs the target plus night-to-night variability drive the "glitch". */
export function sleepEffect(nights: SleepNight[], today: LocalDate): SleepEffect {
  const P = POLICY.bodyState;
  const xs = nights.filter((n) => n.sleepH !== null && diffDays(n.date, today) >= 0 && diffDays(n.date, today) < P.windowDays).map((n) => n.sleepH as number);
  if (xs.length < P.minSleepNights) return { available: false, nights: xs.length, needed: P.minSleepNights };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
  const deficit = Math.max(0, P.sleepTargetHours - mean);
  // Deficit of 2 h or SD of 2 h each saturate the effect; they add, capped at 1.
  const intensity = clamp(deficit / 2 + sd / 2, 0, 1);
  return { available: true, nights: xs.length, meanHours: mean, deficitHours: deficit, sd, intensity };
}

export type StressEffect = { available: false; entries: number; needed: number } | { available: true; entries: number; mean: number; intensity: number };

/** Trailing-window stress: the mean on a 1–10 scale drives the red pulse; 4 and below is calm. */
export function stressEffect(entries: Array<{ date: LocalDate; stress: number | null }>, today: LocalDate): StressEffect {
  const P = POLICY.bodyState;
  const xs = entries.filter((e) => e.stress !== null && diffDays(e.date, today) >= 0 && diffDays(e.date, today) < P.windowDays).map((e) => e.stress as number);
  if (xs.length < P.minStressEntries) return { available: false, entries: xs.length, needed: P.minStressEntries };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { available: true, entries: xs.length, mean, intensity: clamp((mean - 4) / 6, 0, 1) };
}
