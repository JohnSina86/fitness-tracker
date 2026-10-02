import { dataGeneration, dataLock } from '@/db/lifecycle';
import { checkinRepo } from '@/db/repos/checkin';
import { profileRepo, restingHrRepo, type Profile } from '@/db/repos/profile';
import { reportRepo, type ReportInputs, type StoredReport } from '@/db/repos/report';
import { seriesRepo, type ReportSeries } from '@/db/repos/series';
import { workoutRepo, type Workout } from '@/db/repos/workout';
import type { Db, DbExecutor } from '@/db/types';
import { addDays, closedPeriodsBetween, type Period } from '@/domain/calendar';
import { CALC_VERSION, POLICY } from '@/domain/policy';
import { computeReport, rulesFromSettings, sourceFingerprint, type ReportInput, type ReportRules, type ReportWorkout } from '@/domain/report';
import { BENCHMARKS, type LocalDate, type Sex } from '@/domain/types';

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
  const inputs: ReportInputs = { rules, restingHrRows, bodyweightBasis: { weighIns: weighIns.length, fallbackUsed: weighIns.length === 0 && fallbackWeight !== null }, sex: profile.sex };
  return { input, inputs, fingerprint };
}

/**
 * The periods a series may publish: those that ended before today. A closed
 * series is additionally bounded by its end date, but never by anything later
 * than today (an imported future end date, or a clock moved backwards, must
 * not expose a month that has not finished).
 */
function closedPeriodsOf(series: ReportSeries, today: LocalDate): Period[] {
  const boundary = series.endDate && addDays(series.endDate, 1) < today ? addDays(series.endDate, 1) : today;
  return closedPeriodsBetween(series.startDate, boundary, series.calendar).filter((p) => (p.start >= series.startDate || p.end >= series.startDate) && p.end < today);
}

/**
 * Concurrent callers (StrictMode double effects, several screens) share one
 * run; a run that starts while another is in flight waits for it and then
 * runs itself, so nothing is ever recomputed twice for the same change. The
 * run holds the shared data lock, so it can never interleave with an import.
 */
let inflight: { gen: number; promise: Promise<StoredReport[]> } | null = null;

/**
 * Brings every closed period up to date and returns the reports that belong
 * to the current series inventory, newest first. Every report consumer goes
 * through here. The profile is read inside the lock (never passed in), so a
 * run queued before an import computes with the imported profile, and a
 * promise cached before an import is never handed to a caller after it.
 */
export function ensureReports(db: Db, today: LocalDate): Promise<StoredReport[]> {
  const gen = dataGeneration.current;
  if (inflight && inflight.gen === gen) return inflight.promise;
  const promise = dataLock.run(() => ensureReportsNow(db, today)).finally(() => {
    if (inflight?.promise === promise) inflight = null;
  });
  inflight = { gen, promise };
  return promise;
}

/** Retained rules are trusted only when complete and in range; anything else (a hand-edited file) is replaced by today's rules. */
function usableRules(r: unknown): r is ReportRules {
  if (!r || typeof r !== 'object') return false;
  const x = r as Partial<ReportRules>;
  const fin = (n: unknown, lo: number, hi: number) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
  const targets = x.strengthTargets as Record<string, unknown> | undefined;
  return x.calcVersion === CALC_VERSION && fin(x.bias, 0, 1) && fin(x.cardioTargetWeekly, 1, 100000) && !!targets && typeof targets === 'object' && BENCHMARKS.every((b) => fin(targets[b], 0.01, 100));
}

/** Every (series, closed period) a report may exist for; stored rows outside it are never rendered. */
function inventoryOf(series: ReportSeries[], today: LocalDate): Array<{ series: ReportSeries; period: Period }> {
  return series.flatMap((s) => closedPeriodsOf(s, today).map((period) => ({ series: s, period })));
}
const inventoryKey = (seriesId: string, periodKey: string) => `${seriesId}|${periodKey}`;

async function listInventory(db: DbExecutor, inventory: Array<{ series: ReportSeries; period: Period }>): Promise<StoredReport[]> {
  const keys = new Set(inventory.map((i) => inventoryKey(i.series.id, i.period.key)));
  return (await reportRepo.listAll(db)).filter((r) => keys.has(inventoryKey(r.seriesId, r.periodKey)) && r.state !== 'stale');
}

/**
 * The rules a stored report is recomputed under: the ones it retained, unless
 * they are unusable (an imported file with empty inputs) or were computed by
 * another calculation version. There is exactly one implementation per build,
 * so an old version cannot be re-run faithfully; such a report is recomputed
 * under today's rules and gets a new rules key, which the UI shows as a break
 * in comparability rather than old numbers under an old label.
 */
function retainedRules(existing: StoredReport, current: ReportRules, sex: Sex): { rules: ReportRules; usable: boolean } {
  const stored = existing.inputs as Partial<ReportInputs> | undefined;
  const r = stored?.rules;
  const usable = usableRules(r);
  if (!usable) return { rules: current, usable };
  // Sex is profile data, not a rule: a corrected sex changes the TRIMP coefficients (via the
  // fingerprint) AND the strength targets, which are sex-specific. The retained bias and cardio
  // target stay; the targets are those of the corrected sex. The rules key changes with them,
  // so the trend shows the break instead of joining incomparable points.
  const was = stored?.sex ?? sexOfTargets(r.strengthTargets);
  if (was !== null && was !== sex) return { rules: { ...r, strengthTargets: { ...POLICY.strengthTargets[sex] } }, usable };
  return { rules: r, usable };
}

/** For reports stored before the sex was recorded: which sex's policy targets these are, if either. */
function sexOfTargets(targets: ReportRules['strengthTargets']): Sex | null {
  const same = (s: Sex) => BENCHMARKS.every((b) => POLICY.strengthTargets[s][b] === targets[b]);
  return same('M') ? 'M' : same('F') ? 'F' : null;
}

/**
 * The report links each lift to the set it came from. The content fingerprint deliberately ignores
 * row ids, so a source workout deleted and re-logged with identical values (or two identical workouts
 * swapping dates) would leave a dead or wrong link: a source that no longer exists with the stored date
 * and values forces a recompute that re-resolves it.
 */
async function sourcesPresent(db: DbExecutor, existing: StoredReport): Promise<boolean> {
  for (const l of existing.results.strength.lifts) {
    if (!l.source) continue;
    const rows = await db.query(
      "SELECT 1 FROM set_entry s JOIN workout_exercise we ON we.id = s.workout_exercise_id JOIN workout w ON w.id = we.workout_id WHERE s.id = ? AND w.id = ? AND w.status = 'completed' AND w.local_date = ? AND s.load_kg = ? AND s.reps = ? AND s.rpe = ?",
      [l.source.setId, l.source.workoutId, l.source.date, l.source.loadKg, l.source.reps, l.source.rpe],
    );
    if (rows.length === 0) return false;
  }
  return true;
}

async function ensureReportsNow(db: Db, today: LocalDate): Promise<StoredReport[]> {
  const profile = await profileRepo.get(db);
  if (!profile) return [];
  const inventory = inventoryOf(await seriesRepo.all(db), today);
  const current = rulesFromSettings(profile.trainingScoreBias, profile.cardioTargetWeekly, profile.sex);
  for (const { series: s, period } of inventory) {
    const existing = await reportRepo.get(db, s.id, period.key);
    const retained = existing ? retainedRules(existing, current, profile.sex) : { rules: current, usable: true };
    const { input, inputs, fingerprint } = await loadInput(db, profile, s, period, retained.rules);
    if (!existing) {
      await reportRepo.insert(db, { seriesId: s.id, results: computeReport(input), inputs, sourceFingerprint: fingerprint });
    } else if (existing.state === 'stale' || !retained.usable || existing.sourceFingerprint !== fingerprint || !(await sourcesPresent(db, existing))) {
      await reportRepo.recompute(db, existing, { results: computeReport(input), inputs, sourceFingerprint: fingerprint });
    }
  }
  return listInventory(db, inventory);
}

/** Explicit action: rewrite every report of the inventory under today's settings (each gets a revision). */
export function recomputeAllUnderCurrentRules(db: Db, today: LocalDate): Promise<StoredReport[]> {
  return dataLock.run(async () => {
    const profile = await profileRepo.get(db);
    if (!profile) return [];
    const rules = rulesFromSettings(profile.trainingScoreBias, profile.cardioTargetWeekly, profile.sex);
    for (const { series: s, period } of inventoryOf(await seriesRepo.all(db), today)) {
      const existing = await reportRepo.get(db, s.id, period.key);
      if (!existing) continue;
      const { input, inputs, fingerprint } = await loadInput(db, profile, s, period, rules);
      await reportRepo.recompute(db, existing, { results: computeReport(input), inputs, sourceFingerprint: fingerprint });
    }
    return ensureReportsNow(db, today);
  });
}
