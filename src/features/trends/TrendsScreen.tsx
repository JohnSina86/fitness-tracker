import type { TFunction } from 'i18next';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { checkinRepo, type Checkin } from '@/db/repos/checkin';
import type { StoredReport } from '@/db/repos/report';
import { workoutRepo } from '@/db/repos/workout';
import { addDays, isLocalDate } from '@/domain/calendar';
import { bestOneRm, isBetterEstimate, type OneRmEstimate } from '@/domain/e1rm';
import { computeInsights, rollingMeanByDate, type Insight } from '@/domain/insights';
import { isPerformedSet } from '@/domain/performed';
import { BENCHMARKS, type Benchmark, type Calendar, type Language, type LocalDate } from '@/domain/types';
import { fmtDate, fmtMonth, fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';
import { ensureReports } from '../report/reportService';

/**
 * Trends: one measure per chart (never a dual axis), a single filter row above
 * everything, validated series colours fixed per entity, and a table twin for
 * every chart. Report indices break where the scoring rules changed.
 */
const PRESETS = [7, 30, 90, 365] as const;

/** Validated against surface #0d0d11 (dataviz validate_palette, dark): slots 1–4. */
const LIFT_COLOR: Record<Benchmark, string> = { squat: 'var(--series-1)', bench: 'var(--series-2)', deadlift: 'var(--series-3)', ohp: 'var(--series-4)' };

export function TrendsScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const lang = profile.language;
  const cal = profile.reportCalendar;
  const today = clock.get().today();

  const [preset, setPreset] = useState<number | 'custom'>(30);
  const [customStart, setCustomStart] = useState(addDays(today, -29));
  const [customEnd, setCustomEnd] = useState(today);
  const start = preset === 'custom' ? customStart : addDays(today, -(preset - 1));
  const end = preset === 'custom' ? customEnd : today;

  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [lifts, setLifts] = useState<Array<{ date: LocalDate } & Partial<Record<Benchmark, number>>>>([]);
  const [reports, setReports] = useState<StoredReport[]>([]);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!isLocalDate(start) || !isLocalDate(end) || start > end) return;
    let alive = true;
    setStale(true);
    void (async () => {
      // Reports come through the lifecycle (missing ones computed, stale or edited ones recomputed), never raw from the table.
      const [cs, ws, rs] = await Promise.all([checkinRepo.range(db, start, end), workoutRepo.listBetween(db, start, end), ensureReports(db, today)]);
      if (!alive) return;
      // Per day and benchmark, the same ranking as the monthly report (tested beats estimated, then higher).
      const byDate = new Map<LocalDate, Partial<Record<Benchmark, OneRmEstimate>>>();
      for (const w of ws) {
        if (w.status !== 'completed') continue;
        for (const e of w.entries) {
          if (!e.exercise.benchmark) continue;
          const best = bestOneRm(
            e.sets
              .filter((s) => isPerformedSet(e.exercise.trackingMode, s) && !s.excludedFromEstimates && s.rpe !== null && (s.reps ?? 0) > 0 && (s.loadKg ?? 0) > 0)
              .map((s) => ({ loadKg: s.loadKg!, reps: s.reps!, rpe: s.rpe! })),
          );
          if (!best) continue;
          const row = byDate.get(w.localDate) ?? {};
          const cur = row[e.exercise.benchmark] ?? null;
          if (isBetterEstimate(best, cur)) row[e.exercise.benchmark] = { value: best.value, kind: best.kind };
          byDate.set(w.localDate, row);
        }
      }
      setCheckins(cs);
      setLifts([...byDate.entries()].map(([date, row]) => ({ date, ...Object.fromEntries(Object.entries(row).map(([b, e]) => [b, e!.value])) }) as { date: LocalDate } & Partial<Record<Benchmark, number>>).sort((a, b) => (a.date < b.date ? -1 : 1)));
      setReports(rs.filter((r) => r.state !== 'stale').reverse());
      setStale(false);
    })();
    return () => {
      alive = false;
    };
  }, [db, profile, today, start, end]);

  const insights = useMemo(() => computeInsights(checkins), [checkins]);
  const weightAvg = rollingMeanByDate(checkins.map((c) => ({ date: c.localDate, value: c.weightKg })), 7, 3);
  const dateTick = (d: string) => fmtDate(d, cal, lang, 'd MMM');

  const metric = (key: keyof Checkin, label: string, unit: string, decimals: number, extra?: ReactNode) => {
    const rows = checkins.filter((c) => c[key] !== null).map((c) => ({ date: c.localDate, v: c[key] as number }));
    return (
      <ChartCard title={label} lang={lang} table={rows.map((r) => [fmtDate(r.date, cal, lang), `${fmtNum(r.v, lang, decimals)} ${unit}`])} empty={rows.length === 0}>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
            <XAxis dataKey="date" tickFormatter={dateTick} stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} minTickGap={24} />
            <YAxis stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} width={36} tickFormatter={(v: number) => fmtNum(v, lang, decimals)} domain={['auto', 'auto']} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => fmtDate(String(d), cal, lang)} formatter={(v) => [`${fmtNum(Number(v), lang, decimals)} ${unit}`, label]} />
            <Line type="monotone" dataKey="v" name={label} stroke="var(--series-1)" strokeWidth={2} dot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--viz-surface)', strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} />
            {extra}
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>
    );
  };

  const weightRows = checkins.map((c, i) => ({ date: c.localDate, w: c.weightKg, avg: weightAvg[i] })).filter((r) => r.w !== null || r.avg !== null);
  const liftKeys = BENCHMARKS.filter((b) => lifts.some((r) => r[b] !== undefined));

  // Report index series, broken (null gap) wherever rules_key differs from the previous report.
  const reportRows = reports.flatMap((r, i) => {
    const res = r.results;
    const row = {
      month: r.periodStart,
      // Labelled with the calendar the report was computed under, not today's setting.
      label: fmtMonth(r.periodStart, r.calendar, lang),
      s: res.strength.component.status === 'available' ? res.strength.component.value : null,
      c: res.cardio.component.status === 'available' ? res.cardio.component.value : null,
      ts: res.trainingScore.status === 'available' ? res.trainingScore.value : null,
      broken: i > 0 && reports[i - 1]!.rulesKey !== r.rulesKey,
    };
    return row.broken ? [{ month: `${r.periodStart}#gap`, label: '', s: null, c: null, ts: null, broken: false }, row] : [row];
  });
  const monthLabel = new Map(reportRows.map((r) => [r.month, r.label]));

  return (
    <div className="screen stack">
      <h1>{t('trends.title')}</h1>

      <div className="seg" role="radiogroup" aria-label={t('trends.range')}>
        {PRESETS.map((p) => (
          <label key={p}><input type="radio" name="range" checked={preset === p} onChange={() => setPreset(p)} /><span>{t('trends.days', { n: fmtNum(p, lang) })}</span></label>
        ))}
        <label><input type="radio" name="range" checked={preset === 'custom'} onChange={() => setPreset('custom')} /><span>{t('trends.custom')}</span></label>
      </div>
      {preset === 'custom' && (
        <div className="row">
          <div className="field">
            <label htmlFor="tr-from">{t('trends.from')}</label>
            <input id="tr-from" className="cyber-input" type="date" dir="ltr" value={customStart} max={customEnd} onChange={(e) => setCustomStart(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="tr-to">{t('trends.to')}</label>
            <input id="tr-to" className="cyber-input" type="date" dir="ltr" value={customEnd} min={customStart} max={today} onChange={(e) => setCustomEnd(e.target.value)} />
          </div>
        </div>
      )}

      <div className="viz" dir="ltr" style={{ opacity: stale ? 0.6 : 1 }}>
        <ChartCard title={t('trends.weight')} lang={lang} empty={weightRows.length === 0} table={weightRows.map((r) => [fmtDate(r.date, cal, lang), r.w === null ? '—' : fmtNum(r.w, lang, 1), r.avg === null ? '—' : fmtNum(r.avg, lang, 1)])} tableHead={[t('trends.date'), t('checkin.weight'), t('trends.weightAvg')]}>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={weightRows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={dateTick} stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} minTickGap={24} />
              <YAxis stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} width={40} domain={['auto', 'auto']} tickFormatter={(v: number) => fmtNum(v, lang, 1)} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => fmtDate(String(d), cal, lang)} formatter={(v, name) => [`${fmtNum(Number(v), lang, 1)} ${t('common.kg')}`, String(name)]} />
              <Legend wrapperStyle={{ color: 'var(--viz-ink)', fontSize: 12 }} />
              <Line type="monotone" dataKey="w" name={t('trends.weighIns')} stroke="var(--series-1)" strokeWidth={0} dot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--viz-surface)', strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false} connectNulls={false} legendType="circle" />
              <Line type="monotone" dataKey="avg" name={t('trends.weightAvg')} stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} legendType="line" />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        {metric('sleepH', t('checkin.sleep'), t('common.h'), 1, <ReferenceLine y={7} stroke="var(--viz-axis)" strokeDasharray="0" ifOverflow="extendDomain" />)}
        {metric('waterL', t('checkin.water'), t('common.l'), 2)}
        {metric('stress', t('checkin.stress'), '', 0)}
        {metric('intake', t('checkin.intake'), '', 0)}

        <ChartCard title={t('trends.e1rm')} lang={lang} empty={lifts.length === 0} tableHead={[t('trends.date'), ...liftKeys.map((b) => t(`exercise.benchmarks.${b}`))]} table={lifts.map((r) => [fmtDate(r.date, cal, lang), ...liftKeys.map((b) => (r[b] === undefined ? '—' : fmtNum(r[b], lang, 1)))])}>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={lifts} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={dateTick} stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} minTickGap={24} />
              <YAxis stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} width={40} domain={['auto', 'auto']} tickFormatter={(v: number) => fmtNum(v, lang)} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(d) => fmtDate(String(d), cal, lang)} formatter={(v, name) => [`${fmtNum(Number(v), lang, 1)} ${t('common.kg')}`, String(name)]} />
              {liftKeys.length > 1 && <Legend wrapperStyle={{ color: 'var(--viz-ink)', fontSize: 12 }} />}
              {liftKeys.map((b) => (
                <Line key={b} type="monotone" dataKey={b} name={t(`exercise.benchmarks.${b}`)} stroke={LIFT_COLOR[b]} strokeWidth={2} dot={{ r: 4, fill: LIFT_COLOR[b], stroke: 'var(--viz-surface)', strokeWidth: 2 }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
          <p className="hint">{t('trends.e1rmNote')}</p>
        </ChartCard>

        <ChartCard title={`${t('trends.reports')} · ${t('trends.allMonths')}`} lang={lang} empty={reports.length === 0} tableHead={[t('trends.month'), t('report.strength'), t('report.cardio'), t('report.trainingScore')]} table={reports.map((r) => [fmtMonth(r.periodStart, r.calendar, lang), idx(r.results.strength.component, lang), idx(r.results.cardio.component, lang), idx(r.results.trainingScore, lang)])}>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={reportRows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
              <XAxis dataKey="month" tickFormatter={(m: string) => (monthLabel.get(m) ?? '').slice(0, 3)} stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} />
              <YAxis domain={[0, 100]} stroke="var(--viz-axis)" tick={{ fill: 'var(--viz-ink)', fontSize: 11 }} width={32} tickFormatter={(v: number) => fmtNum(v, lang)} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(m) => (String(m).endsWith('#gap') ? t('trends.rulesChanged') : (monthLabel.get(String(m)) ?? String(m)))} formatter={(v, name) => [fmtNum(Number(v), lang), String(name)]} />
              <Legend wrapperStyle={{ color: 'var(--viz-ink)', fontSize: 12 }} />
              {reportRows.filter((r) => r.month.endsWith('#gap')).map((r) => <ReferenceLine key={r.month} x={r.month} stroke="var(--viz-axis)" label={{ value: t('trends.rulesChanged'), fill: 'var(--viz-ink)', fontSize: 10, position: 'top' }} />)}
              <Line type="monotone" dataKey="s" name={t('report.strength')} stroke="var(--series-1)" strokeWidth={2} dot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--viz-surface)', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="c" name={t('report.cardio')} stroke="var(--series-2)" strokeWidth={2} dot={{ r: 4, fill: 'var(--series-2)', stroke: 'var(--viz-surface)', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="ts" name={t('report.trainingScore')} stroke="var(--series-3)" strokeWidth={2} dot={{ r: 4, fill: 'var(--series-3)', stroke: 'var(--viz-surface)', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
          <p className="hint">{t('trends.reportsNote')}</p>
        </ChartCard>
      </div>

      <section className="cyber-card quiet stack">
        <h2>{t('trends.insights')}</h2>
        {insights.length === 0 && <p className="muted">{t('trends.noInsights')}</p>}
        {insights.map((i) => <p key={i.kind}>{describeInsight(i, lang, t)}</p>)}
        <p className="hint">{t('trends.insightsNote')}</p>
      </section>
    </div>
  );
}

const tooltipStyle = { background: 'var(--viz-surface)', border: '1px solid var(--viz-grid)', color: 'var(--ui-text-muted)', fontSize: 12 };

const idx = (c: { status: string; value?: number }, lang: Language) => (c.status === 'available' ? fmtNum(c.value ?? null, lang) : '—');

function ChartCard({ title, children, table, tableHead, empty, lang }: { title: string; children: ReactNode; table: string[][]; tableHead?: string[]; empty: boolean; lang: Language }) {
  const { t } = useTranslation();
  return (
    <section className="cyber-card quiet stack chart-card">
      <h3>{title}</h3>
      {empty ? (
        <p className="muted" dir={lang === 'fa' ? 'rtl' : 'ltr'}>{t('trends.noData')}</p>
      ) : (
        <>
          {children}
          <details dir={lang === 'fa' ? 'rtl' : 'ltr'}>
            <summary className="hint">{t('trends.tableView')}</summary>
            <div className="table-scroll"><table className="table">
              {tableHead && <thead><tr>{tableHead.map((h) => <th key={h}>{h}</th>)}</tr></thead>}
              <tbody>{table.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} dir="ltr">{cell}</td>)}</tr>)}</tbody>
            </table></div>
          </details>
        </>
      )}
    </section>
  );
}

function describeInsight(i: Insight, lang: Language, t: TFunction): string {
  switch (i.kind) {
    // `ns` is reserved by i18next (namespace), so the counts use shortN / normalN.
    case 'stress_after_short_sleep':
      return t('trends.insight.stress', { short: fmtNum(i.shortSleep.mean, lang, 1), shortN: fmtNum(i.shortSleep.n, lang), normal: fmtNum(i.normalSleep.mean, lang, 1), normalN: fmtNum(i.normalSleep.n, lang) });
    case 'intake_after_short_sleep':
      return t('trends.insight.intake', { short: fmtNum(i.shortSleep.mean, lang, 1), shortN: fmtNum(i.shortSleep.n, lang), normal: fmtNum(i.normalSleep.mean, lang, 1), normalN: fmtNum(i.normalSleep.n, lang) });
    case 'weight_change':
      return t('trends.insight.weight', { first: fmtNum(i.firstMean, lang, 1), last: fmtNum(i.lastMean, lang, 1), days: fmtNum(i.days, lang), delta: fmtNum(i.lastMean - i.firstMean, lang, 1) });
  }
}

export type { Calendar };
