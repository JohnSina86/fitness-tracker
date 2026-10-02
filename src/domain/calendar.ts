import * as jalali from 'date-fns-jalali';
import type { Calendar, LocalDate } from './types';

/**
 * Calendar-aware date arithmetic on `LocalDate` strings.
 *
 * Storage is always ISO Gregorian `YYYY-MM-DD`. A `LocalDate` is never parsed
 * with `new Date(string)` (that would be UTC); it is split into components and
 * built with the local-time constructor, so a date stays the same date.
 */

export interface Period {
  calendar: Calendar;
  /** `g:2026-10` or `j:1405-07`. Stable key for storage. */
  key: string;
  year: number;
  /** 1-based month in the period's calendar. */
  month: number;
  start: LocalDate;
  end: LocalDate;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function toDate(d: LocalDate): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`Invalid LocalDate: ${d}`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function fromDate(date: Date): LocalDate {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return fromDate(toDate(s)) === s;
}

export function addDays(d: LocalDate, n: number): LocalDate {
  const date = toDate(d);
  date.setDate(date.getDate() + n);
  return fromDate(date);
}

/** b − a in whole days. */
export function diffDays(a: LocalDate, b: LocalDate): number {
  const ms = Date.UTC(...ymd(b)) - Date.UTC(...ymd(a));
  return Math.round(ms / 86_400_000);
}

function ymd(d: LocalDate): [number, number, number] {
  const date = toDate(d);
  return [date.getFullYear(), date.getMonth(), date.getDate()];
}

/** 0 = Sunday … 6 = Saturday (JS convention). */
export function dayOfWeek(d: LocalDate): number {
  return toDate(d).getDay();
}

/** Jalali weeks start Saturday; Gregorian weeks start Monday. */
export function weekStartDay(calendar: Calendar): number {
  return calendar === 'jalali' ? 6 : 1;
}

export function startOfWeek(d: LocalDate, calendar: Calendar): LocalDate {
  const back = (dayOfWeek(d) - weekStartDay(calendar) + 7) % 7;
  return addDays(d, -back);
}

export function compare(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export const minDate = (a: LocalDate, b: LocalDate): LocalDate => (a < b ? a : b);
export const maxDate = (a: LocalDate, b: LocalDate): LocalDate => (a > b ? a : b);

/** Year and 1-based month of `d` in the given calendar. */
export function monthOf(d: LocalDate, calendar: Calendar): { year: number; month: number } {
  const date = toDate(d);
  if (calendar === 'jalali') {
    return { year: jalali.getYear(date), month: jalali.getMonth(date) + 1 };
  }
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

export function dayOfMonth(d: LocalDate, calendar: Calendar): number {
  const date = toDate(d);
  return calendar === 'jalali' ? jalali.getDate(date) : date.getDate();
}

export function isFirstDayOfMonth(d: LocalDate, calendar: Calendar): boolean {
  return dayOfMonth(d, calendar) === 1;
}

export function daysInMonth(year: number, month: number, calendar: Calendar): number {
  const p = monthPeriod(year, month, calendar);
  return diffDays(p.start, p.end) + 1;
}

export function periodKey(year: number, month: number, calendar: Calendar): string {
  return `${calendar === 'jalali' ? 'j' : 'g'}:${pad(year, 4)}-${pad(month)}`;
}

export function monthPeriod(year: number, month: number, calendar: Calendar): Period {
  if (month < 1 || month > 12) throw new Error(`Invalid month ${month}`);
  let start: Date;
  let end: Date;
  if (calendar === 'jalali') {
    start = jalali.newDate(year, month - 1, 1);
    end = jalali.endOfMonth(start);
  } else {
    start = new Date(year, month - 1, 1);
    end = new Date(year, month, 0);
  }
  return {
    calendar,
    key: periodKey(year, month, calendar),
    year,
    month,
    start: fromDate(start),
    end: fromDate(end),
  };
}

export function periodContaining(d: LocalDate, calendar: Calendar): Period {
  const { year, month } = monthOf(d, calendar);
  return monthPeriod(year, month, calendar);
}

export function previousPeriod(p: Period): Period {
  return p.month === 1
    ? monthPeriod(p.year - 1, 12, p.calendar)
    : monthPeriod(p.year, p.month - 1, p.calendar);
}

export function nextPeriod(p: Period): Period {
  return p.month === 12
    ? monthPeriod(p.year + 1, 1, p.calendar)
    : monthPeriod(p.year, p.month + 1, p.calendar);
}

export function isInPeriod(d: LocalDate, p: Period): boolean {
  return d >= p.start && d <= p.end;
}

/** Every day from `start` to `end` inclusive. */
export function eachDay(start: LocalDate, end: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Closed months strictly before the one containing `today`, newest first, back to (and including) the month containing `from`. */
export function closedPeriodsBetween(from: LocalDate, today: LocalDate, calendar: Calendar): Period[] {
  const out: Period[] = [];
  const first = periodContaining(from, calendar);
  let p = previousPeriod(periodContaining(today, calendar));
  while (p.start >= first.start) {
    out.push(p);
    p = previousPeriod(p);
  }
  return out;
}
