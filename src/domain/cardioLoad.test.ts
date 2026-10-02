import { describe, expect, it } from 'vitest';
import { monthPeriod } from './calendar';
import { cardioLoadComponent } from './cardioLoad';
import { weekSlices } from './periods';

const weeks = weekSlices(monthPeriod(2026, 10, 'gregorian')); // 5 counted

describe('cardioLoadComponent', () => {
  it('averages weekly TRIMP across counted weeks, zero weeks included', () => {
    const r = cardioLoadComponent({
      weeks,
      targetWeekly: 300,
      sessions: [
        { date: '2026-10-06', trimp: 100 },
        { date: '2026-10-13', trimp: 200 },
      ],
    });
    expect(r.weeklyLoads.map((w) => w.load)).toEqual([0, 100, 200, 0, 0]);
    expect(r.meanWeekly).toBe(60);
    expect(r.component).toEqual({ status: 'available', value: 20, coverage: 1 });
  });

  it('sessions without HR lower coverage but do not contribute load', () => {
    const r = cardioLoadComponent({
      weeks,
      targetWeekly: 300,
      sessions: [
        { date: '2026-10-06', trimp: 150 },
        { date: '2026-10-07', trimp: null },
      ],
    });
    expect(r.sessionsTotal).toBe(2);
    expect(r.sessionsWithHr).toBe(1);
    expect(r.component).toMatchObject({ status: 'available', coverage: 0.5 });
  });

  it('all sessions without HR → insufficient (no_hr_data), not zero', () => {
    const r = cardioLoadComponent({ weeks, targetWeekly: 300, sessions: [{ date: '2026-10-06', trimp: null }] });
    expect(r.component).toEqual({ status: 'insufficient_data', reasons: ['no_hr_data'] });
  });

  it('no sessions → insufficient (no_cardio_sessions)', () => {
    expect(cardioLoadComponent({ weeks, targetWeekly: 300, sessions: [] }).component).toEqual({
      status: 'insufficient_data',
      reasons: ['no_cardio_sessions'],
    });
  });

  it('ignores sessions in uncounted edge weeks or outside the month', () => {
    const nov = weekSlices(monthPeriod(2026, 11, 'gregorian'));
    const r = cardioLoadComponent({
      weeks: nov,
      targetWeekly: 300,
      sessions: [
        { date: '2026-11-01', trimp: 999 }, // uncounted edge week
        { date: '2026-10-30', trimp: 999 }, // outside
        { date: '2026-11-03', trimp: 300 },
      ],
    });
    expect(r.sessionsTotal).toBe(1);
    expect(r.meanWeekly).toBe(75);
  });

  it('caps at 100', () => {
    const r = cardioLoadComponent({
      weeks,
      targetWeekly: 300,
      sessions: weeks.map((w) => ({ date: w.inMonthStart, trimp: 5000 })),
    });
    expect(r.component).toMatchObject({ status: 'available', value: 100 });
  });
});
