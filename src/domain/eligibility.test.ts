import { describe, expect, it } from 'vitest';
import { monthPeriod } from './calendar';
import { evaluateEligibility } from './eligibility';

const oct = monthPeriod(2026, 10, 'gregorian'); // 5 counted weeks: 10-01..04, 05..11, 12..18, 19..25, 26..31

describe('evaluateEligibility', () => {
  it('is eligible when every counted week has 2 distinct workout days', () => {
    const r = evaluateEligibility({
      period: oct,
      workoutDates: [
        '2026-10-01', '2026-10-03',
        '2026-10-06', '2026-10-08',
        '2026-10-13', '2026-10-15',
        '2026-10-20', '2026-10-22',
        '2026-10-27', '2026-10-29',
      ],
      profileCreatedDate: '2026-09-01',
    });
    expect(r.eligible).toBe(true);
    expect(r.countedWeeks).toBe(5);
    expect(r.metWeeks).toBe(5);
    expect(r.reasons).toEqual([]);
  });

  it('refuses when a counted week is short, and names it', () => {
    const r = evaluateEligibility({
      period: oct,
      workoutDates: [
        '2026-10-01', '2026-10-03',
        '2026-10-06', // only one this week
        '2026-10-13', '2026-10-15',
        '2026-10-20', '2026-10-22',
        '2026-10-27', '2026-10-29',
      ],
      profileCreatedDate: '2026-09-01',
    });
    expect(r.eligible).toBe(false);
    expect(r.reasons).toEqual(['weeks_below_minimum']);
    expect(r.metWeeks).toBe(4);
    expect(r.weeks.find((w) => w.weekStart === '2026-10-05')).toMatchObject({ workoutDays: 1, met: false });
  });

  it('counts distinct days, not records', () => {
    const r = evaluateEligibility({
      period: monthPeriod(2027, 2, 'gregorian'), // 4 full weeks
      workoutDates: ['2027-02-01', '2027-02-01', '2027-02-01'],
      profileCreatedDate: '2026-01-01',
    });
    expect(r.weeks[0]).toMatchObject({ workoutDays: 1, met: false });
  });

  it('ignores dates outside the period and uncounted edge weeks', () => {
    const nov = monthPeriod(2026, 11, 'gregorian'); // 4 counted weeks; Nov 1 and Nov 30 are in uncounted edge weeks
    const r = evaluateEligibility({
      period: nov,
      workoutDates: [
        '2026-10-30', '2026-11-01', '2026-11-30', // edge / outside
        '2026-11-02', '2026-11-04',
        '2026-11-09', '2026-11-11',
        '2026-11-16', '2026-11-18',
        '2026-11-23', '2026-11-25',
      ],
      profileCreatedDate: '2026-01-01',
    });
    expect(r.eligible).toBe(true);
    expect(r.countedWeeks).toBe(4);
    expect(r.weeks[0]).toMatchObject({ counted: false, workoutDays: 1 });
  });

  it('flags a month that started before the profile existed', () => {
    const r = evaluateEligibility({ period: oct, workoutDates: [], profileCreatedDate: '2026-10-15' });
    expect(r.eligible).toBe(false);
    expect(r.reasons).toContain('started_mid_month');
  });

  it('works for Jalali months (Saturday weeks)', () => {
    const mehr = monthPeriod(1405, 7, 'jalali'); // counted weeks start 09-26, 10-03, 10-10, 10-17
    const r = evaluateEligibility({
      period: mehr,
      workoutDates: [
        '2026-09-26', '2026-09-28',
        '2026-10-03', '2026-10-05',
        '2026-10-10', '2026-10-12',
        '2026-10-17', '2026-10-22',
      ],
      profileCreatedDate: '2026-01-01',
    });
    expect(r.countedWeeks).toBe(4);
    expect(r.eligible).toBe(true);
  });
});
