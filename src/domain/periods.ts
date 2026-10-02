import { addDays, diffDays, maxDate, minDate, startOfWeek, type Period } from './calendar';
import { POLICY } from './policy';
import type { LocalDate } from './types';

/** One week overlapping a month period, with the in-month slice made explicit. */
export interface WeekSlice {
  weekStart: LocalDate;
  weekEnd: LocalDate;
  inMonthStart: LocalDate;
  inMonthEnd: LocalDate;
  inMonthDays: number;
  /** True when the week has ≥ POLICY.eligibility.minInMonthDaysForWeek days in the month. */
  counted: boolean;
}

/**
 * All weeks that overlap the period, in order. Only in-month days are ever
 * used downstream: a counted edge week is judged on its in-month slice, so a
 * report can be final on the 1st even when the week hasn't ended.
 */
export function weekSlices(period: Period): WeekSlice[] {
  const out: WeekSlice[] = [];
  let weekStart = startOfWeek(period.start, period.calendar);
  while (weekStart <= period.end) {
    const weekEnd = addDays(weekStart, 6);
    const inMonthStart = maxDate(weekStart, period.start);
    const inMonthEnd = minDate(weekEnd, period.end);
    const inMonthDays = diffDays(inMonthStart, inMonthEnd) + 1;
    out.push({
      weekStart,
      weekEnd,
      inMonthStart,
      inMonthEnd,
      inMonthDays,
      counted: inMonthDays >= POLICY.eligibility.minInMonthDaysForWeek,
    });
    weekStart = addDays(weekStart, 7);
  }
  return out;
}

export const countedWeeks = (period: Period): WeekSlice[] =>
  weekSlices(period).filter((w) => w.counted);

export function sliceContaining(weeks: WeekSlice[], d: LocalDate): WeekSlice | undefined {
  return weeks.find((w) => d >= w.inMonthStart && d <= w.inMonthEnd);
}
