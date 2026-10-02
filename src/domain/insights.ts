import { POLICY } from './policy';
import type { LocalDate } from './types';

/**
 * Descriptive comparisons only: "on your logged days with X, Y averaged …".
 * Never causal. Each result carries the sample sizes and is withheld below the
 * minimum group size.
 */
export interface DayRecord {
  localDate: LocalDate;
  sleepH: number | null;
  napH: number | null;
  waterL: number | null;
  weightKg: number | null;
  stress: number | null;
  intake: number | null;
}

export interface GroupStat {
  n: number;
  mean: number;
}

export type Insight =
  | { kind: 'stress_after_short_sleep'; shortSleep: GroupStat; normalSleep: GroupStat }
  | { kind: 'intake_after_short_sleep'; shortSleep: GroupStat; normalSleep: GroupStat }
  | { kind: 'weight_change'; firstMean: number; lastMean: number; firstN: number; lastN: number; days: number };

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function split(records: DayRecord[], pick: (r: DayRecord) => number | null, shortMax: number, normalMin: number): { short: number[]; normal: number[] } {
  const short: number[] = [];
  const normal: number[] = [];
  // Sleep is "last night"; stress/intake are "yesterday". A day's sleep precedes
  // that day's waking hours, so we align the same record: sleep(last night) → stress(the day that followed)
  // is recorded on the *next* day's check-in. Pair record i's sleep with record i+1's stress/intake.
  const byDate = new Map(records.map((r) => [r.localDate, r]));
  for (const r of records) {
    if (r.sleepH === null) continue;
    const next = byDate.get(nextDay(r.localDate));
    const v = next ? pick(next) : null;
    if (v === null) continue;
    if (r.sleepH < shortMax) short.push(v);
    else if (r.sleepH >= normalMin) normal.push(v);
  }
  return { short, normal };
}

function nextDay(d: LocalDate): LocalDate {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, day + 1);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function computeInsights(records: DayRecord[]): Insight[] {
  const out: Insight[] = [];
  const min = POLICY.insights.minGroupSize;
  const sorted = [...records].sort((a, b) => (a.localDate < b.localDate ? -1 : 1));

  const stress = split(sorted, (r) => r.stress, 6, 7);
  if (stress.short.length >= min && stress.normal.length >= min) {
    out.push({ kind: 'stress_after_short_sleep', shortSleep: { n: stress.short.length, mean: mean(stress.short) }, normalSleep: { n: stress.normal.length, mean: mean(stress.normal) } });
  }
  const intake = split(sorted, (r) => r.intake, 6, 7);
  if (intake.short.length >= min && intake.normal.length >= min) {
    out.push({ kind: 'intake_after_short_sleep', shortSleep: { n: intake.short.length, mean: mean(intake.short) }, normalSleep: { n: intake.normal.length, mean: mean(intake.normal) } });
  }

  const weights = sorted.filter((r) => r.weightKg !== null);
  if (weights.length >= 2 * min) {
    const first = weights.slice(0, 7).map((r) => r.weightKg as number);
    const last = weights.slice(-7).map((r) => r.weightKg as number);
    if (first.length >= min && last.length >= min) {
      const span = sorted.length ? daysBetween(weights[0]!.localDate, weights[weights.length - 1]!.localDate) : 0;
      out.push({ kind: 'weight_change', firstMean: mean(first), lastMean: mean(last), firstN: first.length, lastN: last.length, days: span });
    }
  }
  return out;
}

function daysBetween(a: LocalDate, b: LocalDate): number {
  const p = (d: LocalDate) => {
    const [y, m, day] = d.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, day);
  };
  return Math.round((p(b) - p(a)) / 86_400_000);
}

/**
 * Trailing rolling mean over a calendar window: for each point, the mean of the
 * non-null values dated within the `windowDays` days ending on that point's
 * date (so "7-day average" means seven days, not seven records). Null where
 * fewer than `minCount` values fall in the window. Points must be date-sorted.
 */
export function rollingMeanByDate(points: Array<{ date: LocalDate; value: number | null }>, windowDays: number, minCount: number): Array<number | null> {
  return points.map((p, i) => {
    const inWindow: number[] = [];
    for (let j = i; j >= 0; j--) {
      const q = points[j]!;
      if (daysBetween(q.date, p.date) >= windowDays) break;
      if (q.value !== null) inWindow.push(q.value);
    }
    return inWindow.length >= minCount ? mean(inWindow) : null;
  });
}
