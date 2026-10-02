import { Mutex } from '@/db/mutex';
import { checkinRepo } from '@/db/repos/checkin';
import type { Profile } from '@/db/repos/profile';
import { restingHrRepo } from '@/db/repos/profile';
import { reportRepo, type ReportInputs, type StoredReport } from '@/db/repos/report';
import { seriesRepo, type ReportSeries } from '@/db/repos/series';
import { workoutRepo, type Workout } from '@/db/repos/workout';
import type { Db, DbExecutor } from '@/db/types';
import { addDays, closedPeriodsBetween, type Period } from '@/domain/calendar';
import { POLICY } from '@/domain/policy';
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
    sets: e.sets.map((s) => ({ setType: s.setType, reps: s.reps, loadKg: s.loadKg, seconds: s.seconds, rpe: s.rpe, excludedFromEstimates: s.excludedFromEstimates })),
    cardio: e.cardio ? { durationMin: e.cardio.durationMin, avgHr: e.cardio.avgHr } : null,
  })),
});

async function loadInput(db: DbExecutor, profile: Profile, series: ReportSeries, period: Period, rules: ReportRules) {
  const [workouts, checkins, fallbackWeight, hrRows] = await Promise.all([
    workoutRepo.listBetween(db, period.start, period.end),
    checkinRepo.range(db, period.start, period.end),
    checkinRepo.latestWeightBefore(db, period.start, POLICY.bodyweight.fallbackLookbackDays),
    restingHrRepo.history(db),
  ]);
  const restingHrRows: Array<[LocalDate, number]> = hrRows.map((r) => [r.effectiveDate, r.bpm]);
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
 * runs itself, so nothing is ever recomputed twice for the same change.
 */
const serial = new Mutex();
let inflight: Promise<StoredReport[]> | null = null;

/** Brings every closed period up to date and returns all reports, newest first. */
export function ensureReports(db: Db, profile: Profile, today: LocalDate): Promise<StoredReport[]> {
  if (inflight) return inflight;
  inflight = serial.run(() => ensureReportsNow(db, profile, today)).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function ensureReportsNow(db: Db, profile: Profile, today: LocalDate): Promise<StoredReport[]> {
  const series = await seriesRepo.all(db);
  const current = rulesFromSettings(profile.trainingScoreBias, profile.cardioTargetWeekly, profile.sex);
  for (const s of series) {
    for (const period of closedPeriodsOf(s, today)) {
      const existing = await reportRepo.get(db, s.id, period.key);
      const rules = existing ? existing.inputs.rules : current;
      const { input, inputs, fingerprint } = await loadInput(db, profile, s, period, rules);
      if (!existing) {
        await reportRepo.insert(db, { seriesId: s.id, results: computeReport(input), inputs, sourceFingerprint: fingerprint });
      } else if (existing.state === 'stale' || existing.sourceFingerprint !== fingerprint) {
        await reportRepo.recompute(db, existing, { results: computeReport(input), inputs, sourceFingerprint: fingerprint });
      }
    }
  }
  return reportRepo.listAll(db);
}

/** Explicit action: rewrite every report under today's settings (each gets a revision). */
export function recomputeAllUnderCurrentRules(db: Db, profile: Profile, today: LocalDate): Promise<StoredReport[]> {
  return serial.run(async () => {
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
