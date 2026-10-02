import { describe, expect, it } from 'vitest';
import { ageAt, hrMaxTanaka, trimp } from './trimp';

describe('ageAt / hrMaxTanaka', () => {
  it('counts whole years', () => {
    expect(ageAt('1996-10-02', '2026-10-02')).toBe(30);
    expect(ageAt('1996-10-03', '2026-10-02')).toBe(29);
    expect(ageAt('2000-02-29', '2026-02-28')).toBe(25);
  });
  it('Tanaka', () => {
    expect(hrMaxTanaka(30)).toBeCloseTo(187, 6);
    expect(hrMaxTanaka(50)).toBeCloseTo(173, 6);
  });
});

describe('trimp', () => {
  // Hand-calculated: x = (150−60)/(190−60) = 0.692307…
  const base = { durationMin: 30, avgHr: 150, hrRest: 60, hrMax: 190 } as const;

  it('male coefficients 0.64 / 1.92', () => {
    const r = trimp({ ...base, sex: 'M' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBeCloseTo(50.22, 1);
      expect(r.flagged).toBe(false);
      expect(r.x).toBeCloseTo(0.6923, 3);
    }
  });

  it('female coefficients 0.86 / 1.67 (not 0.64 / 1.67)', () => {
    const r = trimp({ ...base, sex: 'F' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toBeCloseTo(56.76, 1);
      // The reviewer's flagged bug would give ≈ 42.24 here.
      expect(r.value).not.toBeCloseTo(42.24, 0);
    }
  });

  it('scales linearly with duration', () => {
    const a = trimp({ ...base, sex: 'M' });
    const b = trimp({ ...base, durationMin: 60, sex: 'M' });
    if (a.ok && b.ok) expect(b.value / a.value).toBeCloseTo(2, 9);
  });

  it('flags avgHr above estimated HRmax, keeps computing with x = 1', () => {
    const r = trimp({ ...base, avgHr: 200, sex: 'M' });
    expect(r.ok && r.flagged).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(30 * 1 * 0.64 * Math.exp(1.92), 6);
  });

  it('rejects invalid input instead of producing numbers', () => {
    expect(trimp({ ...base, durationMin: 0, sex: 'M' })).toEqual({ ok: false, error: 'invalid_duration' });
    expect(trimp({ ...base, avgHr: NaN, sex: 'M' })).toEqual({ ok: false, error: 'invalid_hr' });
    expect(trimp({ ...base, hrMax: 60, sex: 'M' })).toEqual({ ok: false, error: 'hrmax_not_above_rest' });
    expect(trimp({ ...base, avgHr: 60, sex: 'M' })).toEqual({ ok: false, error: 'hr_not_above_rest' });
  });
});
