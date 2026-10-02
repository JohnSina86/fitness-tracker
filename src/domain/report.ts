import type { Period } from './calendar';
import { cardioLoadComponent, type CardioLoadResult } from './cardioLoad';
import { bestOneRm } from './e1rm';
import { evaluateEligibility, type Eligibility } from './eligibility';
import { hashOf } from './hash';
import { isPerformedCardio, isPerformedSet } from './performed';
import { weekSlices } from './periods';
import { CALC_VERSION, POLICY } from './policy';
import { monthBodyweight, strengthComponent, type LiftEstimate, type StrengthResult } from './strength';
import { trainingScore } from './trainingScore';
import { ageAt, hrMaxTanaka, trimp } from './trimp';
import type { Benchmark, Component, LocalDate, Sex, SetType, TrackingMode } from './types';

/**
 * Pure monthly report computation. Everything it needs is passed in; the
 * service layer loads rows and persists the result.
 */
export interface ReportSet {
  id: string;
  setType: SetType;
  reps: number | null;
  loadKg: number | null;
  seconds: number | null;
  rpe: number | null;
  excludedFromEstimates: boolean;
}

export interface ReportEntry {
  exerciseId: string;
  trackingMode: TrackingMode;
  benchmark: Benchmark | null;
  sets: ReportSet[];
  cardio: { durationMin: number | null; avgHr: number | null } | null;
}

export interface ReportWorkout {
  id: string;
  localDate: LocalDate;
  status: 'draft' | 'completed';
  entries: ReportEntry[];
}

/** Scale-changing settings; identical rules ⇒ comparable reports. */
export interface ReportRules {
  calcVersion: number;
  bias: number;
  cardioTargetWeekly: number;
  strengthTargets: Record<Benchmark, number>;
}

export interface ReportInput {
  period: Period;
  seriesStart: LocalDate;
  sex: Sex;
  dob: LocalDate;
  rules: ReportRules;
  workouts: ReportWorkout[];
  /** In-period weigh-ins (kg). */
  weighIns: number[];
  /** Latest weigh-in before the period within the lookback, if any. */
  fallbackWeight: number | null;
  /** Resting HR effective on a date (null when none recorded yet). */
  restingHrAt: (date: LocalDate) => number | null;
}

export interface CardioSessionResult {
  workoutId: string;
  date: LocalDate;
  durationMin: number;
  avgHr: number | null;
  hrRest: number | null;
  hrMax: number;
  trimp: number | null;
  flagged: boolean;
  reason: 'no_hr' | 'no_resting_hr' | 'invalid' | null;
}

export interface ReportResults {
  calcVersion: number;
  period: { key: string; start: LocalDate; end: LocalDate; calendar: Period['calendar'] };
  eligibility: Eligibility;
  strength: StrengthResult;
  cardio: CardioLoadResult & { sessions: CardioSessionResult[] };
  trainingScore: Component;
  /** Benchmarks that contributed; part of comparability. */
  benchmarkSet: Benchmark[];
  rulesKey: string;
}

export function rulesKey(rules: ReportRules, benchmarkSet: Benchmark[]): string {
  return hashOf({ ...rules, benchmarkSet: [...benchmarkSet].sort() });
}

export function rulesFromSettings(bias: number, cardioTargetWeekly: number, sex: Sex): ReportRules {
  return { calcVersion: CALC_VERSION, bias, cardioTargetWeekly, strengthTargets: { ...POLICY.strengthTargets[sex] } };
}

/**
 * Hash of every source value that feeds the report (never ids/timestamps).
 * `restingHrRows` must be only the rows that can affect this period (the one in
 * effect at its start plus any effective inside it); the service selects them,
 * so a resting-HR update dated after the period never revises it.
 */
export function sourceFingerprint(input: Pick<ReportInput, 'workouts' | 'weighIns' | 'fallbackWeight' | 'sex' | 'dob' | 'period' | 'seriesStart'> & { restingHrRows: Array<[LocalDate, number]> }): string {
  const workouts = input.workouts
    .filter((w) => w.status === 'completed')
    .map((w) => ({
      d: w.localDate,
      e: w.entries.map((e) => ({
        m: e.trackingMode,
        b: e.benchmark,
        s: e.sets.map((s) => [s.setType, s.reps, s.loadKg, s.seconds, s.rpe, s.excludedFromEstimates ? 1 : 0]),
        c: e.cardio ? [e.cardio.durationMin, e.cardio.avgHr] : null,
      })),
    }))
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  return hashOf({ p: input.period.key, ss: input.seriesStart, sex: input.sex, dob: input.dob, w: workouts, bw: input.weighIns, fb: input.fallbackWeight, hr: input.restingHrRows });
}

export function computeReport(input: ReportInput): ReportResults {
  const { period, rules, sex, dob } = input;
  const completed = input.workouts.filter((w) => w.status === 'completed');

  // Performed workout days (the predicate, applied here exactly as in SQL).
  const performedDates = completed
    .filter((w) => w.entries.some((e) => e.sets.some((s) => isPerformedSet(e.trackingMode, s)) || (e.cardio !== null && isPerformedCardio(e.cardio))))
    .map((w) => w.localDate);
  const eligibility = evaluateEligibility({ period, workoutDates: performedDates, profileCreatedDate: input.seriesStart });

  // Strength: best e1RM per benchmark from performed, non-excluded working sets,
  // each carrying the set it came from so the report can show and exclude it.
  const lifts: LiftEstimate[] = [];
  for (const w of completed) {
    for (const e of w.entries) {
      if (!e.benchmark) continue;
      const candidates = e.sets.filter((s) => isPerformedSet(e.trackingMode, s) && !s.excludedFromEstimates && s.rpe !== null && (s.reps ?? 0) > 0 && (s.loadKg ?? 0) > 0);
      const best = bestOneRm(candidates.map((s) => ({ loadKg: s.loadKg as number, reps: s.reps as number, rpe: s.rpe as number })));
      if (!best) continue;
      const src = candidates[best.setIndex]!;
      lifts.push({
        benchmark: e.benchmark,
        e1rm: best.value,
        kind: best.kind,
        source: { workoutId: w.id, setId: src.id, date: w.localDate, loadKg: src.loadKg as number, reps: src.reps as number, rpe: src.rpe as number },
      });
    }
  }
  const bodyweight = monthBodyweight(input.weighIns, input.fallbackWeight);
  const strengthRaw = strengthComponent({ lifts, bodyweight, targets: rules.strengthTargets });
  const benchmarkSet = strengthRaw.lifts.map((l) => l.benchmark);

  // Cardio: TRIMP per performed cardio entry.
  const sessions: CardioSessionResult[] = [];
  for (const w of completed) {
    for (const e of w.entries) {
      if (e.trackingMode !== 'cardio' || !e.cardio || !isPerformedCardio(e.cardio)) continue;
      const hrRest = input.restingHrAt(w.localDate);
      const hrMax = hrMaxTanaka(ageAt(dob, w.localDate));
      const base = { workoutId: w.id, date: w.localDate, durationMin: e.cardio.durationMin as number, avgHr: e.cardio.avgHr, hrRest, hrMax };
      if (e.cardio.avgHr === null) {
        sessions.push({ ...base, trimp: null, flagged: false, reason: 'no_hr' });
        continue;
      }
      if (hrRest === null) {
        sessions.push({ ...base, trimp: null, flagged: false, reason: 'no_resting_hr' });
        continue;
      }
      const r = trimp({ durationMin: base.durationMin, avgHr: e.cardio.avgHr, hrRest, hrMax, sex });
      sessions.push(r.ok ? { ...base, trimp: r.value, flagged: r.flagged, reason: null } : { ...base, trimp: null, flagged: false, reason: 'invalid' });
    }
  }
  const cardioBase = cardioLoadComponent({
    sessions: sessions.map((s) => ({ date: s.date, trimp: s.trimp })),
    weeks: weekSlices(period),
    targetWeekly: rules.cardioTargetWeekly,
  });
  // Sessions that had HR but no resting HR are a distinct, fixable reason.
  if (cardioBase.component.status === 'insufficient_data' && cardioBase.component.reasons.includes('no_hr_data') && sessions.some((s) => s.reason === 'no_resting_hr')) {
    cardioBase.component = { status: 'insufficient_data', reasons: ['no_resting_hr'] };
  }

  // Eligibility gates every published score: the strength and cardio
  // components, the per-lift indices and the composite. Raw measurements
  // (e1RM, ratio, TRIMP per session) and consistency stay visible.
  const notEligible: Component = { status: 'insufficient_data', reasons: ['not_eligible'] };
  const strength: StrengthResult = eligibility.eligible
    ? strengthRaw
    : { ...strengthRaw, component: notEligible, lifts: strengthRaw.lifts.map((l) => ({ ...l, index: null })) };
  if (!eligibility.eligible) cardioBase.component = notEligible;
  const score = trainingScore(strength.component, cardioBase.component, rules.bias);

  return {
    calcVersion: rules.calcVersion,
    period: { key: period.key, start: period.start, end: period.end, calendar: period.calendar },
    eligibility,
    strength,
    cardio: { ...cardioBase, sessions },
    trainingScore: score,
    benchmarkSet,
    rulesKey: rulesKey(rules, benchmarkSet),
  };
}
