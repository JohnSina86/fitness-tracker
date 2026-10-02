import { describe, expect, it } from 'vitest';
import { POLICY } from './policy';
import { liftIndex, monthBodyweight, strengthComponent } from './strength';

describe('monthBodyweight', () => {
  it('mean of ≥4 weigh-ins is normal confidence', () => {
    expect(monthBodyweight([80, 81, 79, 80], null)).toMatchObject({ value: 80, confidence: 'normal', weighIns: 4 });
  });
  it('1–3 weigh-ins is low confidence', () => {
    expect(monthBodyweight([82], null)).toMatchObject({ value: 82, confidence: 'low', source: 'month_mean' });
  });
  it('falls back to a recent value, low confidence', () => {
    expect(monthBodyweight([], 78)).toMatchObject({ value: 78, confidence: 'low', source: 'recent_fallback' });
  });
  it('is null with nothing', () => {
    expect(monthBodyweight([], null)).toBeNull();
    expect(monthBodyweight([0, NaN], null)).toBeNull();
  });
});

describe('liftIndex', () => {
  it('hits 100 at the target and caps above it', () => {
    expect(liftIndex(2.0, 2.0)).toBe(100);
    expect(liftIndex(2.6, 2.0)).toBe(100);
    expect(liftIndex(1.0, 2.0)).toBe(50);
  });
});

describe('strengthComponent', () => {
  const bw = { value: 80, confidence: 'normal', source: 'month_mean', weighIns: 5 } as const;

  it('averages per-lift indices against app targets', () => {
    const r = strengthComponent({
      targets: POLICY.strengthTargets.M,
      bodyweight: bw,
      lifts: [
        { benchmark: 'squat', e1rm: 160, kind: 'estimated' }, // 2.0 / 2.0 → 100
        { benchmark: 'bench', e1rm: 100, kind: 'estimated' }, // 1.25 / 1.5 → 83.33
      ],
    });
    expect(r.component).toMatchObject({ status: 'available', coverage: 0.5 });
    if (r.component.status === 'available') expect(r.component.value).toBeCloseTo((100 + 83.333) / 2, 2);
    expect(r.lifts.map((l) => l.benchmark)).toEqual(['squat', 'bench']);
  });

  it('uses female targets', () => {
    const r = strengthComponent({
      targets: POLICY.strengthTargets.F,
      bodyweight: { ...bw, value: 60 },
      lifts: [
        { benchmark: 'squat', e1rm: 90, kind: 'estimated' }, // 1.5 → 100
        { benchmark: 'deadlift', e1rm: 60, kind: 'estimated' }, // 1.0 / 2.0 → 50
      ],
    });
    if (r.component.status === 'available') expect(r.component.value).toBe(75);
  });

  it('keeps the best per benchmark, and a tested single beats any estimate', () => {
    const r = strengthComponent({
      targets: POLICY.strengthTargets.M,
      bodyweight: bw,
      lifts: [
        { benchmark: 'squat', e1rm: 185, kind: 'estimated' },
        { benchmark: 'squat', e1rm: 170, kind: 'tested' },
        { benchmark: 'ohp', e1rm: 60, kind: 'estimated' },
        { benchmark: 'ohp', e1rm: 65, kind: 'estimated' },
      ],
    });
    expect(r.lifts[0]).toMatchObject({ benchmark: 'squat', e1rm: 170, kind: 'tested' });
    expect(r.lifts[1]).toMatchObject({ benchmark: 'ohp', e1rm: 65 });
  });

  it('fewer than 2 lifts → insufficient data, never 0, raw e1RM still returned', () => {
    // 60 / 80 = 0.75 ratio against a 1.5 target → index 50
    const r = strengthComponent({ targets: POLICY.strengthTargets.M, bodyweight: bw, lifts: [{ benchmark: 'bench', e1rm: 60, kind: 'estimated' }] });
    expect(r.component).toEqual({ status: 'insufficient_data', reasons: ['too_few_benchmark_lifts'] });
    expect(r.lifts[0]).toMatchObject({ e1rm: 60, ratio: 0.75, index: 50 });
  });

  it('no bodyweight → insufficient data, ratio null', () => {
    const r = strengthComponent({
      targets: POLICY.strengthTargets.M,
      bodyweight: null,
      lifts: [
        { benchmark: 'squat', e1rm: 160, kind: 'estimated' },
        { benchmark: 'bench', e1rm: 100, kind: 'estimated' },
      ],
    });
    expect(r.component).toEqual({ status: 'insufficient_data', reasons: ['no_bodyweight'] });
    expect(r.lifts[0]!.ratio).toBeNull();
  });

  it('uses the targets it is given, not current policy', () => {
    const r = strengthComponent({
      targets: { squat: 1.0, bench: 1.0, deadlift: 1.0, ohp: 1.0 },
      bodyweight: bw,
      lifts: [
        { benchmark: 'squat', e1rm: 80, kind: 'estimated' },
        { benchmark: 'bench', e1rm: 40, kind: 'estimated' },
      ],
    });
    expect(r.component).toMatchObject({ status: 'available', value: 75 });
  });

  it('never exceeds 100 even with absurd lifts', () => {
    const r = strengthComponent({
      targets: POLICY.strengthTargets.M,
      bodyweight: bw,
      lifts: [
        { benchmark: 'squat', e1rm: 900, kind: 'estimated' },
        { benchmark: 'bench', e1rm: 900, kind: 'estimated' },
        { benchmark: 'deadlift', e1rm: 900, kind: 'estimated' },
        { benchmark: 'ohp', e1rm: 900, kind: 'estimated' },
      ],
    });
    expect(r.component).toEqual({ status: 'available', value: 100, coverage: 1 });
  });
});
