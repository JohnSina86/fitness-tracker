import { toDate } from './calendar';
import { POLICY } from './policy';
import type { LocalDate, Sex } from './types';

/** Whole years between `dob` and `on`. */
export function ageAt(dob: LocalDate, on: LocalDate): number {
  const a = toDate(dob);
  const b = toDate(on);
  let age = b.getFullYear() - a.getFullYear();
  const beforeBirthday =
    b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/** Tanaka et al. 2001. A population estimate, not an individual measurement. */
export function hrMaxTanaka(ageYears: number): number {
  return POLICY.hrMax.intercept - POLICY.hrMax.slope * ageYears;
}

export interface TrimpInput {
  durationMin: number;
  avgHr: number;
  hrRest: number;
  hrMax: number;
  sex: Sex;
}

export type TrimpError = 'invalid_duration' | 'invalid_hr' | 'hrmax_not_above_rest' | 'hr_not_above_rest';

export type TrimpResult =
  | {
      ok: true;
      value: number;
      /** Heart-rate reserve fraction actually used (capped at 1). */
      x: number;
      /** avgHr exceeded the estimated HRmax; raw value kept, x capped at 1. */
      flagged: boolean;
    }
  | { ok: false; error: TrimpError };

/**
 * Banister TRIMP = t · x · a · e^(b·x), with sex-specific (a, b):
 * male 0.64 / 1.92, female 0.86 / 1.67. x = HR reserve fraction (Karvonen).
 * This measures training *load*, not aerobic capacity.
 */
export function trimp(input: TrimpInput): TrimpResult {
  const { durationMin, avgHr, hrRest, hrMax, sex } = input;
  if (!(durationMin > 0) || !Number.isFinite(durationMin)) return { ok: false, error: 'invalid_duration' };
  if (![avgHr, hrRest, hrMax].every((v) => Number.isFinite(v) && v > 0)) return { ok: false, error: 'invalid_hr' };
  if (!(hrMax > hrRest)) return { ok: false, error: 'hrmax_not_above_rest' };
  if (!(avgHr > hrRest)) return { ok: false, error: 'hr_not_above_rest' };

  const raw = (avgHr - hrRest) / (hrMax - hrRest);
  const flagged = raw > 1;
  const x = flagged ? 1 : raw;
  const { a, b } = POLICY.trimp[sex];
  return { ok: true, value: durationMin * x * a * Math.exp(b * x), x, flagged };
}
