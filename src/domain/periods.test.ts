import { describe, expect, it } from 'vitest';
import { monthPeriod } from './calendar';
import { countedWeeks, weekSlices } from './periods';

describe('weekSlices (Gregorian, Monday start)', () => {
  it('October 2026 (starts Thu, ends Sat) has 5 counted weeks', () => {
    const weeks = weekSlices(monthPeriod(2026, 10, 'gregorian'));
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toMatchObject({
      weekStart: '2026-09-28',
      weekEnd: '2026-10-04',
      inMonthStart: '2026-10-01',
      inMonthEnd: '2026-10-04',
      inMonthDays: 4,
      counted: true,
    });
    expect(weeks[4]).toMatchObject({
      weekStart: '2026-10-26',
      weekEnd: '2026-11-01',
      inMonthStart: '2026-10-26',
      inMonthEnd: '2026-10-31',
      inMonthDays: 6,
      counted: true,
    });
    expect(countedWeeks(monthPeriod(2026, 10, 'gregorian'))).toHaveLength(5);
  });

  it('November 2026 (starts Sun, ends Mon) drops both 1-day edge weeks', () => {
    const weeks = weekSlices(monthPeriod(2026, 11, 'gregorian'));
    expect(weeks).toHaveLength(6);
    expect(weeks[0]).toMatchObject({ inMonthDays: 1, counted: false });
    expect(weeks[5]).toMatchObject({ inMonthDays: 1, counted: false });
    expect(countedWeeks(monthPeriod(2026, 11, 'gregorian')).map((w) => w.weekStart)).toEqual([
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
      '2026-11-23',
    ]);
  });

  it('a month ending mid-week is judged on in-month days only', () => {
    // Sept 2026 ends on Wednesday; the last week has 3 in-month days → not counted.
    const weeks = weekSlices(monthPeriod(2026, 9, 'gregorian'));
    const last = weeks[weeks.length - 1]!;
    expect(last).toMatchObject({ weekStart: '2026-09-28', inMonthEnd: '2026-09-30', inMonthDays: 3, counted: false });
  });

  it('February 2027 (starts Mon, 28 days) is exactly 4 full weeks', () => {
    const weeks = weekSlices(monthPeriod(2027, 2, 'gregorian'));
    expect(weeks).toHaveLength(4);
    expect(weeks.every((w) => w.inMonthDays === 7 && w.counted)).toBe(true);
  });
});

describe('weekSlices (Jalali, Saturday start)', () => {
  it('Mehr 1405 (Wed 23 Sep – Thu 22 Oct) has 4 counted weeks', () => {
    const weeks = weekSlices(monthPeriod(1405, 7, 'jalali'));
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toMatchObject({ weekStart: '2026-09-19', inMonthStart: '2026-09-23', inMonthDays: 3, counted: false });
    expect(weeks[4]).toMatchObject({ weekStart: '2026-10-17', inMonthEnd: '2026-10-22', inMonthDays: 6, counted: true });
    expect(countedWeeks(monthPeriod(1405, 7, 'jalali'))).toHaveLength(4);
  });

  it('Esfand 1404 (29 days) slices correctly at the year end', () => {
    const weeks = weekSlices(monthPeriod(1404, 12, 'jalali'));
    const total = weeks.reduce((a, w) => a + w.inMonthDays, 0);
    expect(total).toBe(29);
    expect(weeks[weeks.length - 1]!.inMonthEnd).toBe('2026-03-20');
  });
});
