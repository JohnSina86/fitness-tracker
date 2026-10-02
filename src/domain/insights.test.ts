import { describe, expect, it } from 'vitest';
import { computeInsights, rollingMeanByDate, type DayRecord } from './insights';

const day = (i: number, over: Partial<DayRecord>): DayRecord => {
  const d = new Date(2026, 8, 1 + i);
  const pad = (x: number) => String(x).padStart(2, '0');
  return { localDate: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, sleepH: null, napH: null, waterL: null, weightKg: null, stress: null, intake: null, ...over };
};

describe('computeInsights', () => {
  it('pairs last night’s sleep with the following day’s stress and needs ≥5 per group', () => {
    const recs: DayRecord[] = [];
    for (let i = 0; i < 20; i++) {
      const short = i % 2 === 0;
      recs.push(day(i, { sleepH: short ? 5 : 8, stress: i === 0 ? null : recs[i - 1]!.sleepH !== null && recs[i - 1]!.sleepH! < 6 ? 8 : 3 }));
    }
    const out = computeInsights(recs);
    const s = out.find((x) => x.kind === 'stress_after_short_sleep');
    expect(s).toBeTruthy();
    if (s && s.kind === 'stress_after_short_sleep') {
      expect(s.shortSleep.n).toBeGreaterThanOrEqual(5);
      expect(s.shortSleep.mean).toBe(8);
      expect(s.normalSleep.mean).toBe(3);
    }
  });

  it('withholds when a group is too small', () => {
    const recs = Array.from({ length: 8 }, (_, i) => day(i, { sleepH: 8, stress: 3 }));
    expect(computeInsights(recs).find((x) => x.kind === 'stress_after_short_sleep')).toBeUndefined();
  });

  it('weight change compares the first and last 7 weigh-ins with ≥10 weigh-ins', () => {
    const recs = Array.from({ length: 14 }, (_, i) => day(i, { weightKg: 80 - i * 0.1 }));
    const w = computeInsights(recs).find((x) => x.kind === 'weight_change');
    expect(w).toBeTruthy();
    if (w && w.kind === 'weight_change') {
      expect(w.firstMean).toBeCloseTo(79.7, 6);
      expect(w.lastMean).toBeCloseTo(79.0, 6);
      expect(w.days).toBe(13);
    }
    expect(computeInsights(recs.slice(0, 9)).find((x) => x.kind === 'weight_change')).toBeUndefined();
  });
});

describe('rollingMeanByDate', () => {
  it('averages over the trailing calendar window ignoring nulls, with a minimum count', () => {
    const pts = (vals: Array<number | null>) => vals.map((value, i) => ({ date: day(i, {}).localDate, value }));
    expect(rollingMeanByDate(pts([1, 2, 3, 4]), 3, 2)).toEqual([null, 1.5, 2, 3]);
    expect(rollingMeanByDate(pts([1, null, 3, null]), 2, 1)).toEqual([1, 1, 3, 3]);
    expect(rollingMeanByDate(pts([1, null, null]), 2, 2)).toEqual([null, null, null]);
  });
  it('counts days, not records: weekly check-ins do not share a 7-day window', () => {
    const weekly = [0, 7, 14, 21].map((i) => ({ date: day(i, {}).localDate, value: 80 - i }));
    expect(rollingMeanByDate(weekly, 7, 1)).toEqual([80, 73, 66, 59]);
    expect(rollingMeanByDate(weekly, 7, 2)).toEqual([null, null, null, null]);
  });
});
