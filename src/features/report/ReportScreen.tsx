import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import type { StoredReport } from '@/db/repos/report';
import { nextPeriod, periodContaining } from '@/domain/calendar';
import type { Component, Language } from '@/domain/types';
import { fmtDate, fmtMonth, fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';
import { ensureReports } from './reportService';

/**
 * Monthly reports. Only closed months exist; the current month shows when it
 * opens. Strength, cardio load and consistency are separate; the Training Score
 * is a labelled composite that is withheld when any weighted part is missing.
 */
export function ReportScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const lang = profile.language;
  const [reports, setReports] = useState<StoredReport[] | null>(null);

  useEffect(() => {
    void ensureReports(db, clock.get().today()).then(setReports);
  }, [db, profile]);

  const today = clock.get().today();
  const opensOn = nextPeriod(periodContaining(today, profile.reportCalendar)).start;

  return (
    <div className="screen stack">
      <h1>{t('report.title')}</h1>
      <p className="hint">{t('report.opensOn', { date: fmtDate(opensOn, profile.reportCalendar, lang) })}</p>
      {reports === null && <p>{t('common.loading')}</p>}
      {reports?.length === 0 && <p className="muted">{t('report.none')}</p>}
      {reports?.map((r, i) => (
        <ReportCard key={r.id} report={r} previous={reports[i + 1] ?? null} lang={lang} />
      ))}
    </div>
  );
}

function ReportCard({ report, previous, lang }: { report: StoredReport; previous: StoredReport | null; lang: Language }) {
  const { t } = useTranslation();
  const res = report.results;
  const el = res.eligibility;
  const rulesChanged = previous !== null && previous.rulesKey !== report.rulesKey;
  const pct = (c: Component) => (c.status === 'available' ? fmtNum(c.value, lang) : null);

  return (
    <section className="cyber-card quiet stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{fmtMonth(report.periodStart, report.calendar, lang)}</h2>
        <span className="hint">{report.state === 'complete' ? t('report.states.complete') : t('report.states.insufficient')}</span>
      </div>
      {report.revisionCount > 0 && <p className="hint">{t('report.revised', { date: fmtDate(report.computedAt.slice(0, 10), report.calendar, lang), n: fmtNum(report.revisionCount, lang) })}</p>}
      {rulesChanged && <p className="hint">{t('report.rulesChanged')}</p>}

      <h3>{t('report.consistency')}</h3>
      <p>{t('report.weeksMet', { met: fmtNum(el.metWeeks, lang), total: fmtNum(el.countedWeeks, lang) })}</p>
      <div className="row">
        {el.weeks.filter((w) => w.counted).map((w) => (
          <span key={w.weekStart} className={`tag ${w.met ? 'met' : ''}`} title={w.inMonthStart}>
            {fmtDate(w.inMonthStart, report.calendar, lang, 'd MMM')}: {fmtNum(w.workoutDays, lang)}
          </span>
        ))}
      </div>
      {!el.eligible && (
        <p className="error">{el.reasons.map((r) => t(`report.reasons.${r}`)).join(' ')}</p>
      )}

      <h3>{t('report.strength')}</h3>
      {res.strength.component.status === 'available' ? (
        <p><strong style={{ color: 'var(--ui-text)' }}>{pct(res.strength.component)}</strong> / 100 · {t('report.coverage', { n: fmtNum(res.strength.lifts.length, lang) })}</p>
      ) : (
        <p className="muted">{t('common.notEnoughData')}: {res.strength.component.reasons.map((r) => t(`report.reasons.${r}`)).join(', ')}</p>
      )}
      {res.strength.lifts.length > 0 && (
        <table className="table">
          <thead><tr><th>{t('report.lift')}</th><th>e1RM</th><th>{t('report.ratio')}</th><th>{t('report.index')}</th></tr></thead>
          <tbody>
            {res.strength.lifts.map((l) => (
              <tr key={l.benchmark}>
                <td>{t(`exercise.benchmarks.${l.benchmark}`)}</td>
                <td dir="ltr">
                  {fmtNum(l.e1rm, lang, 1)} {t('common.kg')} <small className="muted">{t(`report.kinds.${l.kind}`)}</small>
                  {l.source && (
                    <div className="hint" dir={lang === 'fa' ? 'rtl' : 'ltr'}>
                      {t('report.liftSource', { date: fmtDate(l.source.date, report.calendar, lang), load: fmtNum(l.source.loadKg, lang, 1), reps: fmtNum(l.source.reps, lang), rpe: fmtNum(l.source.rpe, lang, 1) })}{' '}
                      <Link to={`/workouts/${l.source.workoutId}`}>{t('report.openWorkout')}</Link>
                    </div>
                  )}
                </td>
                <td dir="ltr">{l.ratio === null ? '—' : `${fmtNum(l.ratio, lang, 2)} / ${fmtNum(l.target, lang, 2)}`}</td>
                <td dir="ltr">{l.index === null ? '—' : fmtNum(l.index, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {res.strength.lifts.length > 0 && <p className="hint">{t('report.excludeHint')}</p>}
      {res.strength.bodyweight && (
        <p className="hint">
          {t('report.bodyweight', { kg: fmtNum(res.strength.bodyweight.value, lang, 1), n: fmtNum(res.strength.bodyweight.weighIns, lang) })}
          {res.strength.bodyweight.confidence === 'low' && <> · {t('report.lowConfidence')}</>}
        </p>
      )}
      <p className="hint">{t('report.targetsNote')}</p>

      <h3>{t('report.cardio')}</h3>
      {res.cardio.component.status === 'available' ? (
        <p>
          <strong style={{ color: 'var(--ui-text)' }}>{pct(res.cardio.component)}</strong> / 100 · {t('report.weeklyTrimp', { n: fmtNum(res.cardio.meanWeekly ?? 0, lang) })} · {t('report.sessionsWithHr', { hr: fmtNum(res.cardio.sessionsWithHr, lang), total: fmtNum(res.cardio.sessionsTotal, lang) })}
        </p>
      ) : (
        <p className="muted">{t('common.notEnoughData')}: {res.cardio.component.reasons.map((r) => t(`report.reasons.${r}`)).join(', ')}</p>
      )}
      {res.cardio.sessions.some((s) => s.flagged) && (
        <p className="hint" role="status">{t('report.hrFlagged', { n: fmtNum(res.cardio.sessions.filter((s) => s.flagged).length, lang) })}</p>
      )}
      <p className="hint">{t('report.cardioNote', { target: fmtNum(report.inputs.rules.cardioTargetWeekly, lang) })}</p>

      <h3>{t('report.trainingScore')}</h3>
      {res.trainingScore.status === 'available' ? (
        <p><strong style={{ color: 'var(--ui-text)', fontSize: '1.5rem' }}>{pct(res.trainingScore)}</strong> / 100 · {t('report.biasUsed', { s: fmtNum(Math.round(report.inputs.rules.bias * 100), lang), c: fmtNum(Math.round((1 - report.inputs.rules.bias) * 100), lang) })}</p>
      ) : (
        <p className="muted">{t('report.withheld')}: {[...new Set(res.trainingScore.reasons.map((r) => r.replace(/^.*:/, '')))].map((r) => t(`report.reasons.${r}`)).join(', ')}</p>
      )}
      <p className="hint">{t('report.scoreNote')}</p>
    </section>
  );
}
