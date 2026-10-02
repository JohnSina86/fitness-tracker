import { sliceContaining, type WeekSlice } from './periods';
import { clamp, insufficient, type Component, type LocalDate } from './types';

export interface CardioSession {
  date: LocalDate;
  /** Null when the session had no usable heart-rate data. */
  trimp: number | null;
}

export interface CardioLoadResult {
  component: Component;
  weeklyLoads: Array<{ weekStart: LocalDate; load: number }>;
  meanWeekly: number | null;
  sessionsTotal: number;
  sessionsWithHr: number;
}

/**
 * Cardio load index = 100 · mean weekly TRIMP over counted weeks ÷ target, capped.
 * Only sessions inside counted weeks' in-month slices contribute. Weeks with no
 * sessions count as 0 load. Sessions without HR count toward consistency
 * elsewhere but not here.
 */
export function cardioLoadComponent(input: {
  sessions: CardioSession[];
  weeks: WeekSlice[];
  targetWeekly: number;
}): CardioLoadResult {
  const counted = input.weeks.filter((w) => w.counted);
  const inRange = input.sessions.filter((s) => sliceContaining(counted, s.date));
  const withHr = inRange.filter((s) => s.trimp !== null && Number.isFinite(s.trimp));

  const base = { sessionsTotal: inRange.length, sessionsWithHr: withHr.length };
  if (counted.length === 0) {
    return { component: insufficient('no_counted_weeks'), weeklyLoads: [], meanWeekly: null, ...base };
  }
  if (inRange.length === 0) {
    return { component: insufficient('no_cardio_sessions'), weeklyLoads: [], meanWeekly: null, ...base };
  }
  if (withHr.length === 0) {
    return { component: insufficient('no_hr_data'), weeklyLoads: [], meanWeekly: null, ...base };
  }

  const weeklyLoads = counted.map((w) => ({
    weekStart: w.weekStart,
    load: withHr
      .filter((s) => s.date >= w.inMonthStart && s.date <= w.inMonthEnd)
      .reduce((a, s) => a + (s.trimp as number), 0),
  }));
  const meanWeekly = weeklyLoads.reduce((a, w) => a + w.load, 0) / weeklyLoads.length;

  return {
    component: {
      status: 'available',
      value: clamp((100 * meanWeekly) / input.targetWeekly, 0, 100),
      coverage: withHr.length / inRange.length,
    },
    weeklyLoads,
    meanWeekly,
    ...base,
  };
}
