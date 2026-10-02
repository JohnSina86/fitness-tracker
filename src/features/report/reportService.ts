import { dataLock } from '@/db/lifecycle';
import { checkinRepo } from '@/db/repos/checkin';
import type { Profile } from '@/db/repos/profile';
import { restingHrRepo } from '@/db/repos/profile';
import { reportRepo, type ReportInputs, type StoredReport } from '@/db/repos/report';
import { seriesRepo, type ReportSeries } from '@/db/repos/series';
import { workoutRepo, type Workout } from '@/db/repos/workout';
import type { Db, DbExecutor } from '@/db/types';
import { addDays, closedPeriodsBetween, type Period } from '@/domain/calendar';
import { CALC_VERSION, POLICY } from '@/domain/policy';
import { computeReport, rulesFromSettings, sourceFingerprint, type ReportInput, type ReportRules, type ReportWorkout } from '@/domain/report';
import type { LocalDate } from '@/domain/types';

/**
 * Report lifecycle: reports exist for every closed period of every series.
 * A report is (re)computed when missing, when marked stale (import), or when
 * the content fingerprint of its sources changed, under the rules it retained.
 * Settings changes never touch existing reports; `recomputeAllUnderCurrentRules`
 * is the explicit action that does.
 */

const toReportWorkout = (w: Workout): ReportWorkout => ({
  id: w.id,
  localDate: w.localDate,
  status: w.status,
  entries: w.entries.map((e) => ({
    exerciseId: e.exerciseId,
    trackingMode: e.exercise.trackingMode,
    benchmark: e.exercise.benchmark,
    sets: e.sets.map((s) => ({ id: s.id, setType: s.setType, reps: s.reps, loadKg: s.loadKg, seconds: s.seconds, rpe: s.rpe, excludedFromEstimates: s.excludedFromEstimates })),
    cardio: e.cardio ? { durationMin: e.cardio.durationMin, avgHr: e.cardio.avgHr } : null,
  })),
});

/**
 * The resting-HR rows that can affect a period: the one in effect at its start
 * (latest effective on or before `start`) and any effective inside it. Rows
 * dated after the period are irrelevant to it and must not revise it.
 */
export function relevantRestingHrRows(rows: Array<[LocalDate, number]>, period: Pick<Period, 'start' | 'end'>): Array<[LocalDate, number]> {
  const sorted = [...rows].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  let baseline: [LocalDate, number] | null = null;
  const inside: Array<[LocalDate, number]> = [];
  for (const r of sorted) {
    if (r[0] <= period.start) baseline = r;
    else if (r[0] <= period.end) inside.push(r);
  }
  return baseline ? [baseline, ...inside] : inside;
}

async function loadInput(db: DbExecutor, profile: Profile, series: ReportSeries, period: Period, rules: ReportRules) {
  const [workouts, checkins, fallbackWeight, hrRows] = await Promise.all([
    workoutRepo.listBetween(db, period.start, period.end),
    checkinRepo.range(db, period.start, period.end),
    checkinRepo.latestWeightBefore(db, period.start, POLICY.bodyweight.fallbackLookbackDays),
    restingHrRepo.history(db),
  ]);
  const restingHrRows = relevantRestingHrRows(hrRows.map((r) => [r.effectiveDate, r.bpm] as [LocalDate, number]), period);
  const restingHrAt = (date: LocalDate) => {
    let v: number | null = null;
    for (const [d, bpm] of restingHrRows) if (d <= date) v = bpm;
    return v;
  };
  const weighIns = checkins.map((c) => c.weightKg).filter((w): w is number => w !== null);
  const input: ReportInput = {
    period,
    seriesStart: series.startDate,
    sex: profile.sex,
    dob: profile.dob,
    rules,
    workouts: workouts.map(toReportWorkout),
    weighIns,
    fallbackWeight,
    restingHrAt,
  };
  const fingerprint = sourceFingerprint({ ...input, restingHrRows });
  const inputs: ReportInputs = { rules, restingHrRows, bodyweightBasis: { weighIns: weighIns.length, fallbackUsed: weighIns.length === 0 && fallbackWeight !== null } };
  return { input, inputs, fingerprint };
}

function closedPeriodsOf(series: ReportSeries, today: LocalDate): Period[] {
  // A closed series ends at end_date; its last complete period is the one before the month containing end_date + 1.
  const boundary = series.endDate ? addDays(series.endDate, 1) : today;
  return closedPeriodsBetween(series.startDate, boundary, series.calendar).filter((p) => p.start >= series.startDate || p.end >= series.startDate);
}

/**
 * Concurrent callers (StrictMode double effects, several screens) share one
 * run; a run that starts while another is in flight waits for it and then
 * runs itself, so nothing is ever recomputed twice for the same change. The
 * run holds the shared data lock, so it can never interleave with an import.
 */
let inflight: Promise<StoredReport[]> | null = null;

/** Brings every closed period up to date and returns all reports, newest first. Every report consumer goes through here. */
export function ensureReports(db: Db, profile: Profile, today: LocalDate): Promise<StoredReport[]> {
  if (inflight) return inflight;
  inflight = dataLock.run(() => ensureReportsNow(db, profile, today)).finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * The rules a stored report is recomputed under: the ones it retained, unless
 * they are unusable (an imported file with empty inputs) or were computed by
 * another calculation version. There is exactly one implementation per build,
 * so an old version cannot be re-run faithfully; such a report is recomputed
 * under today's rules and gets a new rules key, which the UI shows as a break
 * in comparability rather than old numbers under an old label.
 */
function retainedRules(existing: StoredReport, current: ReportRules): { rules: ReportRules; usable: boolean } {
  const r = existing.inputs?.rules;
  const usable = !!r && typeof r.bias === 'number' && typeof r.cardioTargetWeekly === 'number' && !!r.strengthTargets && r.calcVersion === CALC_VERSION;
  return { rules: usable ? r : current, usable };
}

async function ensureReportsNow(db: Db, profile: Profile, today: LocalDate): Promise<StoredReport[]> {
  const series = await seriesRepo.all(db);
  const current = rulesFromSettings(profile.trainingScoreBias, profile.cardioTargetWeekly, profile.sex);
  for (const s of series) {
    for (const period of closedPeriodsOf(s, today)) {
      const existing = await reportRepo.get(db, s.id, period.key);
      const retained = existing ? retainedRules(existing, current) : { rules: current, usable: true };
      const { input, inputs, fingerprint } = await loadInput(db, profile, s, period, retained.rules);
      if (!existing) {
        await reportRepo.insert(db, { seriesId: s.id, results: computeReport(input), inputs, sourceFingerprint: fingerprint });
      } else if (existing.state === 'stale' || !retained.usable || existing.sourceFingerprint !== fingerprint) {
        await reportRepo.recompute(db, existing, { results: computeReport(input), inputs, sourceFingerprint: fingerprint });
      }
    }
  }
  return reportRepo.listAll(db);
}

/** Explicit action: rewrite every report under today's settings (each gets a revision). */
export function recomputeAllUnderCurrentRules(db: Db, profile: Profile, today: LocalDate): Promise<StoredReport[]> {
  return dataLock.run(async () => {
    const rules = rulesFromSettings(profile.trainingScoreBias, profile.cardioTargetWeekly, profile.sex);
    const seriesById = new Map((await seriesRepo.all(db)).map((s) => [s.id, s]));
    for (const existing of await reportRepo.listAll(db)) {
      const s = seriesById.get(existing.seriesId);
      if (!s) continue;
      const period: Period = { calendar: existing.calendar, key: existing.periodKey, start: existing.periodStart, end: existing.periodEnd, year: 0, month: 0 };
      const { input, inputs, fingerprint } = await loadInput(db, profile, s, period, rules);
      await reportRepo.recompute(db, existing, { results: computeReport(input), inputs, sourceFingerprint: fingerprint });
    }
    return ensureReportsNow(db, profile, today);
  });
}
