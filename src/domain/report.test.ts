import { describe, expect, it } from 'vitest';
import { monthPeriod } from './calendar';
import { CALC_VERSION, POLICY } from './policy';
import { computeReport, rulesFromSettings, rulesKey, sourceFingerprint, type ReportInput, type ReportWorkout } from './report';

const oct = monthPeriod(2026, 10, 'gregorian'); // counted weeks: 10-01..04, 05..11, 12..18, 19..25, 26..31

const squat = (date: string, loadKg: number, reps: number, rpe: number, id = date): ReportWorkout => ({
  id,
  localDate: date,
  status: 'completed',
  entries: [{ exerciseId: 'sq', trackingMode: 'weighted', benchmark: 'squat', sets: [{ id: `s-${id}`, setType: 'working', reps, loadKg, seconds: null, rpe, excludedFromEstimates: false }], cardio: null }],
});
const bench = (date: string, loadKg: number, reps: number, rpe: number): ReportWorkout => ({
  id: `b${date}`,
  localDate: date,
  status: 'completed',
  entries: [{ exerciseId: 'bp', trackingMode: 'weighted', benchmark: 'bench', sets: [{ id: `s-b${date}`, setType: 'working', reps, loadKg, seconds: null, rpe, excludedFromEstimates: false }], cardio: null }],
});
const run = (date: string, durationMin: number, avgHr: number | null): ReportWorkout => ({
  id: `r${date}`,
  localDate: date,
  status: 'completed',
  entries: [{ exerciseId: 'run', trackingMode: 'cardio', benchmark: null, sets: [], cardio: { durationMin, avgHr } }],
});

const base = (workouts: ReportWorkout[], extra: Partial<ReportInput> = {}): ReportInput => ({
  period: oct,
  seriesStart: '2026-09-01',
  sex: 'M',
  dob: '1996-05-10',
  rules: rulesFromSettings(0.5, 300, 'M'),
  workouts,
  weighIns: [80, 80, 80, 80],
  fallbackWeight: null,
  restingHrAt: () => 60,
  ...extra,
});

/** Two performed days in every counted week of October 2026. */
const fullMonth: ReportWorkout[] = [
  squat('2026-10-01', 140, 5, 8), bench('2026-10-03', 100, 5, 8),
  squat('2026-10-06', 140, 5, 8), run('2026-10-08', 30, 150),
  squat('2026-10-13', 145, 5, 8), bench('2026-10-15', 100, 5, 8),
  squat('2026-10-20', 145, 5, 8.5), run('2026-10-22', 30, 150),
  squat('2026-10-27', 150, 5, 8), bench('2026-10-29', 102.5, 5, 8),
];

describe('computeReport', () => {
  it('produces all components for a full month', () => {
    const r = computeReport(base(fullMonth));
    expect(r.eligibility).toMatchObject({ eligible: true, countedWeeks: 5, metWeeks: 5 });
    expect(r.strength.lifts.map((l) => l.benchmark)).toEqual(['squat', 'bench']);
    expect(r.strength.lifts[0]!.e1rm).toBeCloseTo(150 * (1 + 7 / 30), 6);
    expect(r.strength.component.status).toBe('available');
    expect(r.cardio.sessions).toHaveLength(2);
    expect(r.cardio.sessions[0]!.trimp).toBeGreaterThan(0);
    expect(r.cardio.component).toMatchObject({ status: 'available', coverage: 1 });
    expect(r.trainingScore.status).toBe('available');
    expect(r.benchmarkSet).toEqual(['squat', 'bench']);
    expect(r.calcVersion).toBe(CALC_VERSION);
  });

  it('withholds every score (but still reports consistency and raw lifts) when a week is short', () => {
    const r = computeReport(base(fullMonth.filter((w) => w.localDate !== '2026-10-03')));
    expect(r.eligibility.eligible).toBe(false);
    expect(r.eligibility.metWeeks).toBe(4);
    expect(r.strength.lifts.length).toBe(2); // raw numbers still there
    expect(r.strength.lifts.every((l) => l.ratio !== null && l.index === null)).toBe(true); // measurement kept, score withheld
    expect(r.strength.component).toEqual({ status: 'insufficient_data', reasons: ['not_eligible'] });
    expect(r.cardio.component).toEqual({ status: 'insufficient_data', reasons: ['not_eligible'] });
    expect(r.cardio.sessions).toHaveLength(2); // raw sessions kept
    expect(r.trainingScore).toMatchObject({ status: 'insufficient_data', reasons: expect.arrayContaining(['strength:not_eligible']) });
  });

  it('each lift names the set it came from', () => {
    const r = computeReport(base(fullMonth));
    expect(r.strength.lifts[0]!.source).toEqual({ workoutId: '2026-10-27', setId: 's-2026-10-27', date: '2026-10-27', loadKg: 150, reps: 5, rpe: 8 });
  });

  it('scores use the retained targets, not current policy', () => {
    const rules = { ...rulesFromSettings(0.5, 300, 'M'), strengthTargets: { squat: 1.0, bench: 1.0, deadlift: 1.0, ohp: 1.0 } };
    const r = computeReport(base(fullMonth, { rules }));
    expect(r.strength.lifts.every((l) => l.target === 1.0 && l.index === 100)).toBe(true);
    expect(r.rulesKey).not.toBe(computeReport(base(fullMonth)).rulesKey);
  });

  it('drafts, planned-only sets and excluded sets never count', () => {
    const planned: ReportWorkout = { id: 'p', localDate: '2026-10-02', status: 'completed', entries: [{ exerciseId: 'sq', trackingMode: 'weighted', benchmark: 'squat', sets: [{ id: 'sp', setType: 'working', reps: null, loadKg: null, seconds: null, rpe: null, excludedFromEstimates: false }], cardio: null }] };
    const draft: ReportWorkout = { ...squat('2026-10-02', 200, 1, 10, 'd'), status: 'draft' };
    const excluded: ReportWorkout = { ...squat('2026-10-02', 200, 1, 10, 'x') };
    excluded.entries[0]!.sets[0]!.excludedFromEstimates = true;
    const r = computeReport(base([...fullMonth, planned, draft, excluded]));
    expect(r.strength.lifts[0]!.e1rm).toBeCloseTo(150 * (1 + 7 / 30), 6); // not 200
    expect(r.eligibility.weeks[0]!.workoutDays).toBe(3); // 10-01, 10-02 (excluded set still performed), 10-03
  });

  it('cardio without resting HR is a distinct reason; without HR it counts for consistency only', () => {
    const noRest = computeReport(base(fullMonth, { restingHrAt: () => null }));
    expect(noRest.cardio.sessions.every((s) => s.reason === 'no_resting_hr')).toBe(true);
    expect(noRest.cardio.component).toEqual({ status: 'insufficient_data', reasons: ['no_resting_hr'] });
    const noHr = computeReport(base(fullMonth.map((w) => (w.id.startsWith('r') ? run(w.localDate, 30, null) : w))));
    expect(noHr.cardio.component).toEqual({ status: 'insufficient_data', reasons: ['no_hr_data'] });
    expect(noHr.eligibility.eligible).toBe(true);
  });

  it('a tested single at RPE 10 is reported as tested', () => {
    const r = computeReport(base([...fullMonth, squat('2026-10-30', 170, 1, 10, 't')]));
    expect(r.strength.lifts[0]).toMatchObject({ e1rm: 170, kind: 'tested' });
  });

  it('started-mid-month series is insufficient', () => {
    const r = computeReport(base(fullMonth, { seriesStart: '2026-10-10' }));
    expect(r.eligibility.reasons).toContain('started_mid_month');
  });
});

describe('rulesKey / sourceFingerprint', () => {
  it('rules key changes with bias, target, calc version or benchmark set, not with anything else', () => {
    const k = rulesKey(rulesFromSettings(0.5, 300, 'M'), ['squat', 'bench']);
    expect(rulesKey(rulesFromSettings(0.5, 300, 'M'), ['bench', 'squat'])).toBe(k);
    expect(rulesKey(rulesFromSettings(0.6, 300, 'M'), ['squat', 'bench'])).not.toBe(k);
    expect(rulesKey(rulesFromSettings(0.5, 600, 'M'), ['squat', 'bench'])).not.toBe(k);
    expect(rulesKey(rulesFromSettings(0.5, 300, 'F'), ['squat', 'bench'])).not.toBe(k);
    expect(rulesKey(rulesFromSettings(0.5, 300, 'M'), ['squat'])).not.toBe(k);
    expect(rulesKey({ ...rulesFromSettings(0.5, 300, 'M'), calcVersion: CALC_VERSION + 1 }, ['squat', 'bench'])).not.toBe(k);
  });

  it('fingerprint depends on content, not ids or order', () => {
    const inp = { workouts: fullMonth, weighIns: [80], fallbackWeight: null, sex: 'M' as const, dob: '1996-05-10', period: oct, seriesStart: '2026-09-01', restingHrRows: [['2026-09-01', 60]] as Array<[string, number]> };
    const f = sourceFingerprint(inp);
    const renamed = fullMonth.map((w) => ({ ...w, id: `${w.id}-x` }));
    expect(sourceFingerprint({ ...inp, workouts: [...renamed].reverse() })).toBe(f);
    const edited = fullMonth.map((w) => (w.localDate === '2026-10-27' ? squat('2026-10-27', 152.5, 5, 8) : w));
    expect(sourceFingerprint({ ...inp, workouts: edited })).not.toBe(f);
    expect(sourceFingerprint({ ...inp, restingHrRows: [['2026-09-01', 58]] })).not.toBe(f);
    expect(sourceFingerprint({ ...inp, weighIns: [81] })).not.toBe(f);
    expect(sourceFingerprint({ ...inp, seriesStart: '2026-10-10' })).not.toBe(f);
  });

  it('policy targets feed the rules', () => {
    expect(rulesFromSettings(0.5, 300, 'F').strengthTargets).toEqual(POLICY.strengthTargets.F);
  });
});
