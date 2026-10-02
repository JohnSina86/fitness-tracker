import { describe, expect, it } from 'vitest';
import { suggestNext, type ExerciseSpec, type WorkingSet } from './progression';

const bar: ExerciseSpec = { mode: 'weighted', incrementKg: 2.5, repMin: 8, repMax: 12 };
const sets = (n: number, reps: number, loadKg: number, rpe: number | null): WorkingSet[] =>
  Array.from({ length: n }, () => ({ reps, loadKg, seconds: null, rpe }));

describe('suggestNext — weighted', () => {
  it('rule 1: missed reps → reduce by max(increment, 5%), rounded down to the increment', () => {
    expect(suggestNext(bar, sets(3, 6, 20, 8))).toEqual({ loadKg: 17.5, reps: 8, rule: 'missed_reps_reduce' });
    // 5% of 200 = 10 > 2.5 → 190
    expect(suggestNext(bar, sets(3, 7, 200, 9))).toEqual({ loadKg: 190, reps: 8, rule: 'missed_reps_reduce' });
    // 5% of 105 = 5.25 → 99.75 → snapped down to 97.5
    expect(suggestNext(bar, sets(3, 5, 105, 9))).toEqual({ loadKg: 97.5, reps: 8, rule: 'missed_reps_reduce' });
  });
  it('reduces from the actual load, rounding only the result (I4-07)', () => {
    expect(suggestNext(bar, sets(3, 6, 21.5, 8))).toEqual({ loadKg: 17.5, reps: 8, rule: 'missed_reps_reduce' });
  });
  it('a recorded zero-rep attempt is a failure, not a skipped set (R08)', () => {
    const r = suggestNext(bar, [...sets(1, 12, 100, 8), { reps: 0, loadKg: 100, seconds: null, rpe: 10 }]);
    expect(r).toEqual({ loadKg: 95, reps: 8, rule: 'missed_reps_reduce' });
  });
  it('rule 1 wins over low RPE', () => {
    expect(suggestNext(bar, sets(3, 6, 100, 6))).toMatchObject({ rule: 'missed_reps_reduce', loadKg: 95 });
  });
  it('rule 1 floors at zero', () => {
    expect(suggestNext(bar, sets(1, 5, 2.5, 8))).toMatchObject({ loadKg: 0 });
  });
  it('rule 2: all sets at top of range, RPE ≤ 8.5 → add increment, reset reps', () => {
    expect(suggestNext(bar, sets(3, 12, 100, 8))).toEqual({ loadKg: 102.5, reps: 8, rule: 'top_of_range_increase' });
  });
  it('rule 2 does not fire when only some sets reached the top', () => {
    const r = suggestNext(bar, [...sets(2, 12, 100, 8), ...sets(1, 10, 100, 8)]);
    expect(r).toEqual({ loadKg: 100, reps: 11, rule: 'add_rep' });
  });
  it('rule 3: easy → add increment, keep reps', () => {
    expect(suggestNext(bar, sets(3, 10, 100, 6.5))).toEqual({ loadKg: 102.5, reps: 10, rule: 'easy_increase' });
  });
  it('rule 4: hard → repeat', () => {
    expect(suggestNext(bar, sets(3, 10, 100, 9.5))).toEqual({ loadKg: 100, reps: 10, rule: 'hard_repeat' });
  });
  it('rule 5: otherwise +1 rep, capped at rep_max', () => {
    expect(suggestNext(bar, sets(3, 10, 100, 8))).toEqual({ loadKg: 100, reps: 11, rule: 'add_rep' });
    expect(suggestNext(bar, [...sets(1, 12, 100, 9), ...sets(1, 11, 100, 9)])).toEqual({ loadKg: 100, reps: 12, rule: 'add_rep' });
  });
  it('unknown RPE is treated as 8 (neutral)', () => {
    expect(suggestNext(bar, sets(3, 10, 100, null))).toMatchObject({ rule: 'add_rep' });
    expect(suggestNext(bar, sets(3, 12, 100, null))).toMatchObject({ rule: 'top_of_range_increase' });
  });
  it('snaps an off-grid load to the increment only when the load changes (I2-11)', () => {
    expect(suggestNext(bar, sets(3, 10, 101, 6))).toMatchObject({ loadKg: 102.5, rule: 'easy_increase' });
    expect(suggestNext(bar, sets(3, 10, 101.5, 9.5))).toEqual({ loadKg: 101.5, reps: 10, rule: 'hard_repeat' });
    expect(suggestNext(bar, sets(3, 10, 101.5, 8))).toEqual({ loadKg: 101.5, reps: 11, rule: 'add_rep' });
  });
  it('returns null without usable sets', () => {
    expect(suggestNext(bar, [])).toBeNull();
    expect(suggestNext(bar, [{ reps: null, loadKg: 100, seconds: null, rpe: 8 }])).toBeNull();
  });
});

describe('suggestNext — other modes', () => {
  it('dumbbell per hand uses the per-hand increment', () => {
    const db: ExerciseSpec = { mode: 'per_hand', incrementKg: 2, repMin: 8, repMax: 12 };
    expect(suggestNext(db, sets(3, 12, 10, 8))).toEqual({ loadKg: 12, reps: 8, rule: 'top_of_range_increase' });
  });

  it('assisted: "harder" means less assistance, "easier" means more', () => {
    const asst: ExerciseSpec = { mode: 'assisted', incrementKg: 2.5, repMin: 8, repMax: 12 };
    expect(suggestNext(asst, sets(3, 12, 30, 8))).toEqual({ loadKg: 27.5, reps: 8, rule: 'top_of_range_increase' });
    expect(suggestNext(asst, sets(3, 6, 30, 9))).toEqual({ loadKg: 32.5, reps: 8, rule: 'missed_reps_reduce' });
    expect(suggestNext(asst, sets(3, 12, 2.5, 7))).toMatchObject({ loadKg: 0 });
  });

  it('bodyweight: reps first, then added load', () => {
    const bwx: ExerciseSpec = { mode: 'bodyweight', incrementKg: 2.5, repMin: 8, repMax: 12 };
    expect(suggestNext(bwx, sets(3, 10, 0, 6))).toEqual({ loadKg: 0, reps: 11, rule: 'easy_add_rep' });
    expect(suggestNext(bwx, sets(3, 12, 0, 8))).toEqual({ loadKg: 2.5, reps: 8, rule: 'top_of_range_increase' });
    expect(suggestNext(bwx, sets(3, 12, 5, 6))).toEqual({ loadKg: 7.5, reps: 8, rule: 'top_of_range_increase' });
    expect(suggestNext(bwx, sets(3, 5, 0, 9))).toEqual({ loadKg: 0, reps: 8, rule: 'missed_reps_reduce' });
  });

  it('hold: +5 s when RPE ≤ 8.5, else repeat', () => {
    const hold: ExerciseSpec = { mode: 'hold', incrementKg: 0, repMin: 1, repMax: 1 };
    const h = (seconds: number, rpe: number): WorkingSet[] => [{ reps: null, loadKg: null, seconds, rpe }];
    expect(suggestNext(hold, h(30, 7))).toEqual({ seconds: 35, rule: 'hold_increase' });
    expect(suggestNext(hold, h(30, 9))).toEqual({ seconds: 30, rule: 'hold_repeat' });
  });

  it('cardio has no resistance suggestion', () => {
    expect(suggestNext({ mode: 'cardio', incrementKg: 0, repMin: 0, repMax: 0 }, sets(1, 1, 1, 1))).toBeNull();
  });
});
