import { isInPeriod, type Period } from './calendar';
import { weekSlices, type WeekSlice } from './periods';
import { POLICY } from './policy';
import type { LocalDate } from './types';

export interface WeekConsistency extends WeekSlice {
  /** Distinct in-month workout days inside this week. */
  workoutDays: number;
  met: boolean;
}

export type EligibilityReason = 'started_mid_month' | 'weeks_below_minimum';

export interface Eligibility {
  weeks: WeekConsistency[];
  countedWeeks: number;
  metWeeks: number;
  eligible: boolean;
  reasons: EligibilityReason[];
}

export interface EligibilityInput {
  period: Period;
  /** Dates of completed workouts (duplicates and out-of-period dates are ignored). */
  workoutDates: LocalDate[];
  /** `profile.created_local_date`; a period starting before it is "started mid-month". */
  profileCreatedDate: LocalDate;
}

/**
 * Consistency is always reported; eligibility gates the scores.
 * A workout day is a distinct local date with a completed workout, so splitting
 * one session into two records does not count twice.
 */
export function evaluateEligibility(input: EligibilityInput): Eligibility {
  const { period, workoutDates, profileCreatedDate } = input;
  const days = new Set(workoutDates.filter((d) => isInPeriod(d, period)));

  const weeks: WeekConsistency[] = weekSlices(period).map((w) => {
    let workoutDays = 0;
    for (const d of days) if (d >= w.inMonthStart && d <= w.inMonthEnd) workoutDays += 1;
    return { ...w, workoutDays, met: workoutDays >= POLICY.eligibility.minWorkoutDaysPerWeek };
  });

  const counted = weeks.filter((w) => w.counted);
  const metWeeks = counted.filter((w) => w.met).length;
  const reasons: EligibilityReason[] = [];
  if (period.start < profileCreatedDate) reasons.push('started_mid_month');
  if (metWeeks < counted.length) reasons.push('weeks_below_minimum');

  return {
    weeks,
    countedWeeks: counted.length,
    metWeeks,
    eligible: reasons.length === 0,
    reasons,
  };
}
