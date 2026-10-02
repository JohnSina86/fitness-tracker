import { describe, expect, it } from 'vitest';
import { trainingScore } from './trainingScore';
import { insufficient, type Component } from './types';

const avail = (value: number, coverage = 1): Component => ({ status: 'available', value, coverage });

describe('trainingScore', () => {
  it('weights by bias', () => {
    expect(trainingScore(avail(80), avail(20), 0.5)).toMatchObject({ value: 50 });
    expect(trainingScore(avail(80), avail(20), 0.8)).toMatchObject({ value: 68 });
  });

  it('bias 1 ignores cardio entirely, bias 0 ignores strength', () => {
    expect(trainingScore(avail(80), insufficient('no_hr_data'), 1)).toMatchObject({ value: 80 });
    expect(trainingScore(insufficient('no_bodyweight'), avail(30), 0)).toMatchObject({ value: 30 });
  });

  it('withholds the composite when a weighted component is missing, carrying reasons', () => {
    expect(trainingScore(insufficient('too_few_benchmark_lifts'), avail(30), 0.5)).toEqual({
      status: 'insufficient_data',
      reasons: ['strength:too_few_benchmark_lifts'],
    });
    expect(trainingScore(avail(80), insufficient('no_cardio_sessions'), 0.5)).toEqual({
      status: 'insufficient_data',
      reasons: ['cardio:no_cardio_sessions'],
    });
  });

  it('rejects an out-of-range bias', () => {
    expect(() => trainingScore(avail(1), avail(1), 1.1)).toThrow(RangeError);
    expect(() => trainingScore(avail(1), avail(1), NaN)).toThrow(RangeError);
  });

  it('property: every valid input gives a finite integer in [0, 100]', () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let i = 0; i < 5000; i++) {
      const s = avail(rnd() * 100, rnd());
      const c = avail(rnd() * 100, rnd());
      const r = trainingScore(s, c, Math.round(rnd() * 10) / 10);
      expect(r.status).toBe('available');
      if (r.status === 'available') {
        expect(Number.isInteger(r.value)).toBe(true);
        expect(r.value).toBeGreaterThanOrEqual(0);
        expect(r.value).toBeLessThanOrEqual(100);
        expect(r.coverage).toBeGreaterThanOrEqual(0);
        expect(r.coverage).toBeLessThanOrEqual(1);
      }
    }
  });
});
