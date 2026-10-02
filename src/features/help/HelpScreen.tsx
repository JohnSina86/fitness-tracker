import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useProfile } from '@/app/profileStore';
import { BENCHMARKS } from '@/domain/types';
import { CALC_VERSION, POLICY } from '@/domain/policy';
import { fmtNum } from '@/i18n/format';

/**
 * How the app works, for future reference. The Formulas section reads its
 * numbers from policy.ts so the page can never drift from the code.
 */
export function HelpScreen() {
  const { t } = useTranslation();
  const profile = useProfile();
  const lang = profile.language;
  const n = (v: number, d = 0) => fmtNum(v, lang, d);
  const P = POLICY;

  const topics = ['checkin', 'workouts', 'suggestions', 'report', 'body'] as const;

  return (
    <div className="screen stack">
      <h1>{t('help.title')}</h1>
      <p>{t('help.intro')}</p>
      {/* Buttons, not `href="#…"` anchors: the app uses a hash router, so a bare hash would be routed (to Home), not scrolled. */}
      <nav className="row" aria-label={t('help.title')}>
        {[...topics, 'formulas', 'glossary', 'privacy'].map((k) => (
          <button key={k} type="button" className="chip" onClick={() => document.getElementById(`help-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            {k === 'formulas' || k === 'glossary' || k === 'privacy' ? t(`help.${k}.title`) : t(`help.topics.${k}.title`)}
          </button>
        ))}
      </nav>

      {topics.map((k) => (
        <section key={k} id={`help-${k}`} className="cyber-card quiet stack">
          <h2>{t(`help.topics.${k}.title`)}</h2>
          {(t(`help.topics.${k}.body`, { returnObjects: true }) as string[]).map((p, i) => <p key={i}>{p}</p>)}
        </section>
      ))}

      <section id="help-formulas" className="cyber-card quiet stack">
        <h2>{t('help.formulas.title')}</h2>
        <p className="hint">{t('help.formulas.version', { v: n(CALC_VERSION) })}</p>

        <h3>{t('help.formulas.e1rm')}</h3>
        <p dir="ltr" className="formula">e1RM = w × (1 + (reps + RIR) / 30), RIR = 10 − RPE</p>
        <p>{t('help.formulas.e1rmBody', { minRpe: n(P.e1rm.minRpe), maxReps: n(P.e1rm.maxEffectiveReps) })}</p>

        <h3>{t('help.formulas.trimp')}</h3>
        <p dir="ltr" className="formula">x = (HRavg − HRrest) / (HRmax − HRrest)</p>
        <p dir="ltr" className="formula">TRIMP = minutes × x × a × e^(b·x)</p>
        <p>{t('help.formulas.trimpBody', { ma: n(P.trimp.M.a, 2), mb: n(P.trimp.M.b, 2), fa: n(P.trimp.F.a, 2), fb: n(P.trimp.F.b, 2), i: n(P.hrMax.intercept), s: n(P.hrMax.slope, 1) })}</p>

        <h3>{t('help.formulas.strength')}</h3>
        <p>{t('help.formulas.strengthBody', { min: n(P.minBenchmarkLifts), weighIns: n(P.bodyweight.normalConfidenceMinWeighIns) })}</p>
        <div className="table-scroll"><table className="table">
          <thead><tr><th>{t('report.lift')}</th><th>{t('onboarding.male')}</th><th>{t('onboarding.female')}</th></tr></thead>
          <tbody>
            {BENCHMARKS.map((b) => (
              <tr key={b}><td>{t(`exercise.benchmarks.${b}`)}</td><td dir="ltr">{n(P.strengthTargets.M[b], 2)}</td><td dir="ltr">{n(P.strengthTargets.F[b], 2)}</td></tr>
            ))}
          </tbody>
        </table></div>

        <h3>{t('help.formulas.cardio')}</h3>
        <p>{t('help.formulas.cardioBody', { target: n(P.cardioLoadTargetWeekly) })}</p>

        <h3>{t('help.formulas.eligibility')}</h3>
        <p>{t('help.formulas.eligibilityBody', { days: n(P.eligibility.minInMonthDaysForWeek), workouts: n(P.eligibility.minWorkoutDaysPerWeek) })}</p>

        <h3>{t('help.formulas.score')}</h3>
        <p dir="ltr" className="formula">Training Score = round(b × Strength + (1 − b) × Cardio load)</p>
        <p>{t('help.formulas.scoreBody')}</p>

        <h3>{t('help.formulas.progression')}</h3>
        <ol>
          {(t('help.formulas.progressionRules', { returnObjects: true }) as string[]).map((r, i) => <li key={i}>{r}</li>)}
        </ol>
        <p>{t('help.formulas.progressionBody', { frac: n(P.progression.reduceFraction * 100), easy: n(P.progression.rpeEasy), top: n(P.progression.rpeTopOfRangeMax, 1), hard: n(P.progression.rpeHard, 1) })}</p>

        <h3>{t('help.formulas.body')}</h3>
        <p>{t('help.formulas.bodyBody', { window: n(P.bodyState.windowDays), decay: n(P.bodyState.decayDays), full: n(P.bodyState.fullBrightnessSets), nights: n(P.bodyState.minSleepNights), target: n(P.bodyState.sleepTargetHours) })}</p>
      </section>

      <section id="help-glossary" className="cyber-card quiet stack">
        <h2>{t('help.glossary.title')}</h2>
        <dl className="hud">
          {(['rpe', 'rir', 'e1rm', 'trimp', 'consistency', 'series'] as const).map((k) => (
            <div key={k}><dt>{t(`help.glossary.${k}.term`)}</dt><dd>{t(`help.glossary.${k}.def`)}</dd></div>
          ))}
        </dl>
      </section>

      <section id="help-privacy" className="cyber-card quiet stack">
        <h2>{t('help.privacy.title')}</h2>
        {(t('help.privacy.body', { returnObjects: true }) as string[]).map((p, i) => <p key={i}>{p}</p>)}
        <Link className="cyber-btn ghost" to="/settings">{t('nav.settings')}</Link>
      </section>
    </div>
  );
}
