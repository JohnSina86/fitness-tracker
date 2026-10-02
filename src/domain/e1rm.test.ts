import { describe, expect, it } from 'vitest';
import { bestOneRm, estimateOneRm } from './e1rm';

describe('estimateOneRm', () => {
  it('applies RPE-adjusted Epley', () => {
    // 100 × 5 @ RPE 8 → RIR 2 → 100 · (1 + 7/30)
    expect(estimateOneRm({ loadKg: 100, reps: 5, rpe: 8 })).toEqual({ value: 100 * (1 + 7 / 30), kind: 'estimated' });
  });
  it('treats a single at RPE 10 as a tested max equal to the load', () => {
    expect(estimateOneRm({ loadKg: 140, reps: 1, rpe: 10 })).toEqual({ value: 140, kind: 'tested' });
  });
  it('a single at RPE 9 is still an estimate above the load', () => {
    const e = estimateOneRm({ loadKg: 140, reps: 1, rpe: 9 })!;
    expect(e.kind).toBe('estimated');
    expect(e.value).toBeCloseTo(140 * (1 + 2 / 30), 6);
  });
  it('rejects sets too far from failure or too long', () => {
    expect(estimateOneRm({ loadKg: 100, reps: 5, rpe: 6.5 })).toBeNull();
    expect(estimateOneRm({ loadKg: 100, reps: 10, rpe: 7 })).toBeNull(); // 10 + 3 = 13 > 12
    expect(estimateOneRm({ loadKg: 100, reps: 10, rpe: 8 })).not.toBeNull(); // 10 + 2 = 12
  });
  it('rejects nonsense input', () => {
    expect(estimateOneRm({ loadKg: 0, reps: 5, rpe: 8 })).toBeNull();
    expect(estimateOneRm({ loadKg: 100, reps: 0, rpe: 8 })).toBeNull();
    expect(estimateOneRm({ loadKg: 100, reps: 2.5, rpe: 8 })).toBeNull();
    expect(estimateOneRm({ loadKg: 100, reps: 5, rpe: 11 })).toBeNull();
  });
});

describe('bestOneRm', () => {
  it('picks the highest estimate and reports its index', () => {
    const best = bestOneRm([
      { loadKg: 100, reps: 5, rpe: 8 },
      { loadKg: 110, reps: 3, rpe: 9 },
      { loadKg: 60, reps: 10, rpe: 7 }, // unusable
    ]);
    expect(best).toMatchObject({ setIndex: 1 });
    expect(best!.value).toBeCloseTo(110 * (1 + 4 / 30), 6);
  });
  it('returns null when nothing is usable', () => {
    expect(bestOneRm([{ loadKg: 60, reps: 10, rpe: 7 }])).toBeNull();
  });
  it('a tested single beats a higher estimate inside one entry (same rule as the monthly aggregate)', () => {
    const best = bestOneRm([
      { loadKg: 160, reps: 5, rpe: 8 }, // estimate 197.3
      { loadKg: 170, reps: 1, rpe: 10 }, // tested 170
    ]);
    expect(best).toMatchObject({ value: 170, kind: 'tested', setIndex: 1 });
  });
});
