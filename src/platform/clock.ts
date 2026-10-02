import { fromDate } from '@/domain/calendar';
import type { LocalDate } from '@/domain/types';

/**
 * Injectable clock: time and zone. Everything that cares about "today" reads
 * it from here so tests and the dev seed can move the date.
 */
export interface Clock {
  now(): Date;
  today(): LocalDate;
  timeZone(): string;
}

const OVERRIDE_KEY = 'ft:clockOverride';

export const systemClock: Clock = {
  now: () => new Date(),
  today: () => fromDate(new Date()),
  timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
};

/** Dev-only: pin "today" via localStorage (`ft:clockOverride` = `YYYY-MM-DD`). */
function overrideClock(): Clock | null {
  if (!import.meta.env.DEV) return null;
  try {
    const d = localStorage.getItem(OVERRIDE_KEY);
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    return {
      now: () => {
        const real = new Date();
        const [y, m, day] = d.split('-').map(Number) as [number, number, number];
        return new Date(y, m - 1, day, real.getHours(), real.getMinutes(), real.getSeconds());
      },
      today: () => d,
      timeZone: systemClock.timeZone,
    };
  } catch {
    return null;
  }
}

let current: Clock = overrideClock() ?? systemClock;

export const clock = {
  get: (): Clock => current,
  set: (c: Clock): void => {
    current = c;
  },
  reset: (): void => {
    current = systemClock;
  },
};
