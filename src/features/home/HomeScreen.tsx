import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { checkinRepo, CHECKIN_FIELDS, isCheckinComplete, type Checkin } from '@/db/repos/checkin';
import { workoutRepo } from '@/db/repos/workout';
import { muscleLoad, sleepEffect, stressEffect, type TrainedEntry } from '@/domain/bodyState';
import { addDays } from '@/domain/calendar';
import { isPerformedSet } from '@/domain/performed';
import { POLICY } from '@/domain/policy';
import { MUSCLE_KEYS, type MuscleKey } from '@/domain/types';
import { BodyMap2D } from '@/hero/BodyMap2D';
import type { BodyVisualState } from '@/hero/Body3D';
import { fmtDate, fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';

const Body3D = lazy(() => import('@/hero/Body3D').then((m) => ({ default: m.Body3D })));

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/**
 * Home: the body model fed by the last 7 days of logged training, sleep and
 * stress, with the numbers behind it beside it. Copy says "recent logged
 * training", never recovery or readiness.
 */
export function HomeScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const lang = profile.language;
  const today = clock.get().today();

  const [today0, setToday0] = useState<Checkin | null>(null);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [entries, setEntries] = useState<TrainedEntry[]>([]);
  const [selected, setSelected] = useState<MuscleKey | null>(null);
  const [mode, setMode] = useState<'3d' | '2d'>(() => (webglAvailable() ? '3d' : '2d'));

  useEffect(() => {
    const from = addDays(today, -(POLICY.bodyState.windowDays - 1));
    void Promise.all([checkinRepo.get(db, today), checkinRepo.range(db, from, today), workoutRepo.listBetween(db, from, today)]).then(([c, cs, ws]) => {
      setToday0(c);
      setCheckins(cs);
      setEntries(
        ws
          .filter((w) => w.status === 'completed')
          .flatMap((w) =>
            w.entries
              .filter((e) => e.exercise.trackingMode !== 'cardio')
              .map((e) => ({ date: w.localDate, sets: e.sets.filter((s) => isPerformedSet(e.exercise.trackingMode, s)).length, muscles: e.exercise.muscles as Array<[MuscleKey, 'primary' | 'secondary']> }))
              .filter((e) => e.sets > 0),
          ),
      );
    });
  }, [db, today]);

  const load = useMemo(() => muscleLoad(entries, today), [entries, today]);
  const sleep = useMemo(() => sleepEffect(checkins.map((c) => ({ date: c.localDate, sleepH: c.sleepH })), today), [checkins, today]);
  const stress = useMemo(() => stressEffect(checkins.map((c) => ({ date: c.localDate, stress: c.stress })), today), [checkins, today]);
  const visual: BodyVisualState = useMemo(
    () => ({
      glow: Object.fromEntries(MUSCLE_KEYS.map((k) => [k, load[k].brightness])) as Record<MuscleKey, number>,
      glitch: sleep.available ? sleep.intensity : 0,
      pulse: stress.available ? stress.intensity : 0,
    }),
    [load, sleep, stress],
  );

  const filled = today0 ? CHECKIN_FIELDS.filter((k) => today0[k] !== null).length : 0;
  const trained = MUSCLE_KEYS.filter((k) => load[k].effectiveSets > 0).sort((a, b) => load[b].effectiveSets - load[a].effectiveSets);
  const water = checkins.map((c) => c.waterL).filter((v): v is number => v !== null);
  const intake = checkins.map((c) => c.intake).filter((v): v is number => v !== null);

  return (
    <div className="screen stack">
      <h1>{t('home.greeting', { name: profile.name })}</h1>

      <section className="cyber-card stack hero">
        <div className="hero-stage">
          {mode === '3d' ? (
            <Suspense fallback={<p className="muted">{t('common.loading')}</p>}>
              <Body3D sex={profile.sex} state={visual} selected={selected} onSelect={setSelected} reducedMotion={profile.reducedMotion} onFallback={() => setMode('2d')} />
            </Suspense>
          ) : (
            <BodyMap2D sex={profile.sex} state={visual} selected={selected} onSelect={setSelected} />
          )}
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="hint">{t('hero.caption')}</span>
          <button type="button" className="cyber-btn ghost small" onClick={() => setMode(mode === '3d' ? '2d' : '3d')}>{mode === '3d' ? t('hero.show2d') : t('hero.show3d')}</button>
        </div>

        {selected ? (
          <p>
            <strong style={{ color: 'var(--ui-text)' }}>{t(`muscles.${selected}`)}</strong>: {t('hero.muscleDetail', { sets: fmtNum(load[selected].effectiveSets, lang, 1), last: load[selected].lastTrained ? fmtDate(load[selected].lastTrained!, profile.reportCalendar, lang) : t('hero.never') })}
          </p>
        ) : (
          <p className="hint">{t('hero.tapHint')}</p>
        )}

        <dl className="hud">
          <div><dt>{t('hero.trained')}</dt><dd>{trained.length ? trained.slice(0, 5).map((k) => t(`muscles.${k}`)).join(' · ') : t('hero.nothingYet')}</dd></div>
          <div><dt>{t('hero.sleep')}</dt><dd>{sleep.available ? t('hero.sleepDetail', { mean: fmtNum(sleep.meanHours, lang, 1), sd: fmtNum(sleep.sd, lang, 1), n: fmtNum(sleep.nights, lang) }) : t('hero.needNights', { n: fmtNum(sleep.nights, lang), needed: fmtNum(sleep.needed, lang) })}</dd></div>
          <div><dt>{t('hero.stress')}</dt><dd>{stress.available ? t('hero.stressDetail', { mean: fmtNum(stress.mean, lang, 1), n: fmtNum(stress.entries, lang) }) : t('hero.needEntries', { n: fmtNum(stress.entries, lang), needed: fmtNum(stress.needed, lang) })}</dd></div>
          <div><dt>{t('hero.water')}</dt><dd>{water.length ? t('hero.waterDetail', { mean: fmtNum(water.reduce((a, b) => a + b, 0) / water.length, lang, 2), n: fmtNum(water.length, lang) }) : '—'}</dd></div>
          <div><dt>{t('hero.intake')}</dt><dd>{intake.length ? t('hero.intakeDetail', { mean: fmtNum(intake.reduce((a, b) => a + b, 0) / intake.length, lang, 1), n: fmtNum(intake.length, lang) }) : '—'}</dd></div>
        </dl>
      </section>

      <div className="cyber-card quiet stack">
        <p>{isCheckinComplete(today0) ? t('home.checkinDone') : t('home.checkinTodo', { n: fmtNum(filled, lang), total: fmtNum(CHECKIN_FIELDS.length, lang) })}</p>
        <Link className="cyber-btn ghost" to="/checkin">{t('home.goCheckin')}</Link>
      </div>
    </div>
  );
}
