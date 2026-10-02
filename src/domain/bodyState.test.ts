import { describe, expect, it } from 'vitest';
import { muscleLoad, sleepEffect, stressEffect } from './bodyState';

describe('muscleLoad', () => {
  it('weights primary 1, secondary 0.5, decays with age, and uses a fixed brightness reference', () => {
    const m = muscleLoad(
      [
        { date: '2026-10-02', sets: 4, muscles: [['quads', 'primary'], ['glutes', 'secondary']] },
        { date: '2026-09-29', sets: 4, muscles: [['chest', 'primary']] }, // 3 days ago → e^-1
        { date: '2026-09-20', sets: 10, muscles: [['lats', 'primary']] }, // outside the 7-day window
      ],
      '2026-10-02',
    );
    expect(m.quads.effectiveSets).toBeCloseTo(4, 6);
    expect(m.glutes.effectiveSets).toBeCloseTo(2, 6);
    expect(m.chest.effectiveSets).toBeCloseTo(4 * Math.exp(-1), 6);
    expect(m.lats.effectiveSets).toBe(0);
    expect(m.quads.brightness).toBeCloseTo(0.4, 6); // 4 / 10, independent of other muscles
    expect(m.quads.lastTrained).toBe('2026-10-02');
    expect(m.lats.lastTrained).toBeNull();
  });
  it('caps brightness at 1', () => {
    const m = muscleLoad([{ date: '2026-10-02', sets: 30, muscles: [['abs', 'primary']] }], '2026-10-02');
    expect(m.abs.brightness).toBe(1);
  });
});

describe('sleepEffect', () => {
  const night = (d: number, h: number | null) => ({ date: `2026-10-${String(d).padStart(2, '0')}`, sleepH: h });
  it('is unavailable below 4 nights', () => {
    expect(sleepEffect([night(1, 7), night(2, 7), night(3, null)], '2026-10-07')).toMatchObject({ available: false, nights: 2, needed: 4 });
  });
  it('deficit and variability both raise the intensity', () => {
    const good = sleepEffect([night(2, 7.5), night(3, 7.5), night(4, 7.5), night(5, 7.5)], '2026-10-07');
    expect(good).toMatchObject({ available: true, intensity: 0 });
    const short = sleepEffect([night(2, 5), night(3, 5), night(4, 5), night(5, 5)], '2026-10-07');
    if (short.available) expect(short.intensity).toBeCloseTo(1, 6); // deficit 2 h
    const erratic = sleepEffect([night(2, 5), night(3, 9), night(4, 5), night(5, 9)], '2026-10-07');
    if (erratic.available) {
      expect(erratic.deficitHours).toBe(0);
      expect(erratic.sd).toBe(2);
      expect(erratic.intensity).toBeCloseTo(1, 6);
    }
  });
  it('ignores nights outside the window', () => {
    expect(sleepEffect([night(1, 5), night(2, 5), night(3, 5), night(4, 5)], '2026-10-20')).toMatchObject({ available: false });
  });
});

describe('stressEffect', () => {
  const e = (d: number, s: number | null) => ({ date: `2026-10-${String(d).padStart(2, '0')}`, stress: s });
  it('needs 4 entries and maps 4→0, 10→1', () => {
    expect(stressEffect([e(1, 9), e(2, 9), e(3, 9)], '2026-10-04')).toMatchObject({ available: false });
    expect(stressEffect([e(1, 4), e(2, 4), e(3, 4), e(4, 4)], '2026-10-04')).toMatchObject({ available: true, intensity: 0 });
    expect(stressEffect([e(1, 10), e(2, 10), e(3, 10), e(4, 10)], '2026-10-04')).toMatchObject({ available: true, intensity: 1 });
  });
});
