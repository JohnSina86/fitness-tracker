import { describe, expect, it } from 'vitest';
import {
  addDays,
  closedPeriodsBetween,
  daysInMonth,
  dayOfWeek,
  diffDays,
  isFirstDayOfMonth,
  isLocalDate,
  monthOf,
  monthPeriod,
  nextPeriod,
  periodContaining,
  previousPeriod,
  startOfWeek,
  toDate,
  fromDate,
} from './calendar';

describe('LocalDate basics', () => {
  it('round-trips without timezone drift', () => {
    expect(fromDate(toDate('2026-10-02'))).toBe('2026-10-02');
    expect(fromDate(toDate('2024-02-29'))).toBe('2024-02-29');
  });
  it('validates', () => {
    expect(isLocalDate('2026-10-02')).toBe(true);
    expect(isLocalDate('2026-02-30')).toBe(false);
    expect(isLocalDate('2026-1-2')).toBe(false);
    expect(isLocalDate(20261002)).toBe(false);
  });
  it('adds and diffs across DST and month ends', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(diffDays('2026-10-01', '2026-10-31')).toBe(30);
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2);
  });
  it('knows weekdays', () => {
    expect(dayOfWeek('2026-10-01')).toBe(4); // Thursday
    expect(dayOfWeek('2026-10-02')).toBe(5); // Friday
  });
});

describe('week starts', () => {
  it('Gregorian weeks start Monday', () => {
    expect(startOfWeek('2026-10-02', 'gregorian')).toBe('2026-09-28');
    expect(startOfWeek('2026-09-28', 'gregorian')).toBe('2026-09-28');
    expect(startOfWeek('2026-10-04', 'gregorian')).toBe('2026-09-28'); // Sunday belongs to the week before
  });
  it('Jalali weeks start Saturday', () => {
    expect(startOfWeek('2026-10-02', 'jalali')).toBe('2026-09-26');
    expect(startOfWeek('2026-09-26', 'jalali')).toBe('2026-09-26');
    expect(startOfWeek('2026-09-25', 'jalali')).toBe('2026-09-19');
  });
});

describe('Gregorian months', () => {
  it('builds periods', () => {
    expect(monthPeriod(2026, 10, 'gregorian')).toMatchObject({
      key: 'g:2026-10',
      start: '2026-10-01',
      end: '2026-10-31',
    });
    expect(monthPeriod(2026, 2, 'gregorian').end).toBe('2026-02-28');
    expect(monthPeriod(2028, 2, 'gregorian').end).toBe('2028-02-29');
  });
  it('navigates across years', () => {
    expect(previousPeriod(monthPeriod(2026, 1, 'gregorian')).key).toBe('g:2025-12');
    expect(nextPeriod(monthPeriod(2026, 12, 'gregorian')).key).toBe('g:2027-01');
  });
});

describe('Jalali months', () => {
  it('1 Mehr 1405 is 23 Sep 2026 and Mehr has 30 days', () => {
    const p = monthPeriod(1405, 7, 'jalali');
    expect(p).toMatchObject({ key: 'j:1405-07', start: '2026-09-23', end: '2026-10-22' });
    expect(daysInMonth(1405, 7, 'jalali')).toBe(30);
  });
  it('first six months have 31 days', () => {
    expect(daysInMonth(1405, 1, 'jalali')).toBe(31);
    expect(monthPeriod(1405, 1, 'jalali').start).toBe('2026-03-21');
  });
  it('Esfand leap years: 1403 has 30 days, 1404 has 29', () => {
    expect(daysInMonth(1403, 12, 'jalali')).toBe(30);
    expect(monthPeriod(1403, 12, 'jalali').end).toBe('2025-03-20');
    expect(daysInMonth(1404, 12, 'jalali')).toBe(29);
    expect(monthPeriod(1404, 12, 'jalali').end).toBe('2026-03-20');
  });
  it('maps dates to Jalali months', () => {
    expect(monthOf('2026-10-02', 'jalali')).toEqual({ year: 1405, month: 7 });
    expect(monthOf('2026-10-23', 'jalali')).toEqual({ year: 1405, month: 8 });
    expect(periodContaining('2026-10-23', 'jalali').key).toBe('j:1405-08');
  });
  it('detects the first of the month in each calendar', () => {
    expect(isFirstDayOfMonth('2026-09-23', 'jalali')).toBe(true);
    expect(isFirstDayOfMonth('2026-09-23', 'gregorian')).toBe(false);
    expect(isFirstDayOfMonth('2026-10-01', 'gregorian')).toBe(true);
    expect(isFirstDayOfMonth('2026-10-01', 'jalali')).toBe(false);
  });
  it('navigates across the Jalali year end', () => {
    expect(previousPeriod(monthPeriod(1405, 1, 'jalali')).key).toBe('j:1404-12');
    expect(nextPeriod(monthPeriod(1404, 12, 'jalali')).key).toBe('j:1405-01');
  });
});

describe('closedPeriodsBetween', () => {
  it('lists closed months newest first, back to the month of the profile start', () => {
    const keys = closedPeriodsBetween('2026-07-15', '2026-10-02', 'gregorian').map((p) => p.key);
    expect(keys).toEqual(['g:2026-09', 'g:2026-08', 'g:2026-07']);
  });
  it('is empty when the profile started this month', () => {
    expect(closedPeriodsBetween('2026-10-01', '2026-10-02', 'gregorian')).toEqual([]);
  });
  it('works in Jalali', () => {
    const keys = closedPeriodsBetween('2026-08-01', '2026-10-02', 'jalali').map((p) => p.key);
    expect(keys).toEqual(['j:1405-06', 'j:1405-05']);
  });
});
