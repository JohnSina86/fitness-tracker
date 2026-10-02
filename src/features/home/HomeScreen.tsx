import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode, type RefObject } from 'react';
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
import { MuscleChips } from '@/hero/MuscleChips';
import type { BodyVisualState } from '@/hero/Body3D';
import { fmtDate, fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';

const Body3D = lazy(() => import('@/hero/Body3D').then((m) => ({ default: m.Body3D })));

/** three r163+ renders with WebGL 2 only, so WebGL 1 counts as unavailable. */
function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

/** Renderer initialisation or a render-time failure in the 3D view hands over to the muscle list instead of crashing Home. */
class HeroErrorBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('3D hero failed; using the muscle list', error, info.componentStack);
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The OS "prefers reduced motion" setting, live. Combined with the app setting in JS so shaders and controls stop too, not only CSS. */
function usePrefersReducedMotion(): boolean {
  const [v, setV] = useState(() => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false));
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setV(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return v;
}

/** True while the element is at least partly on screen and the page is visible; the 3D view renders nothing otherwise. */
function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(true);
  const [pageVisible, setPageVisible] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'));
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(([e]) => setVisible(e?.isIntersecting ?? true), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  useEffect(() => {
    const on = () => setPageVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible && pageVisible;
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
  // 'list' is the fallback (no WebGL 2, context lost, persistent frame-budget misses): the same muscles as tappable chips.
  const [mode, setMode] = useState<'3d' | 'list'>(() => (webglAvailable() ? '3d' : 'list'));
  const stageRef = useRef<HTMLDivElement>(null);
  // Each manual return to 3D remounts the boundary (a controlled retry after a failure).
  const [heroAttempt, setHeroAttempt] = useState(0);
  const active = useOnScreen(stageRef);
  const osReducedMotion = usePrefersReducedMotion();
  const reducedMotion = profile.reducedMotion || osReducedMotion;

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
        {mode === '3d' ? (
          <div className="hero-stage" ref={stageRef}>
            <HeroErrorBoundary key={heroAttempt} onError={() => setMode('list')}>
              <Suspense fallback={<p className="muted">{t('common.loading')}</p>}>
                <Body3D sex={profile.sex} state={visual} selected={selected} onSelect={setSelected} reducedMotion={reducedMotion} active={active} onFallback={() => setMode('list')} />
              </Suspense>
            </HeroErrorBoundary>
          </div>
        ) : (
          <div className="stack" ref={stageRef}>
            <p className="hint">{t('hero.fallback')}</p>
            <MuscleChips state={visual} selected={selected} onSelect={setSelected} />
          </div>
        )}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="hint">{t('hero.caption')}</span>
          {mode === 'list' && (
            <button type="button" className="cyber-btn ghost small" onClick={() => { setHeroAttempt((n) => n + 1); setMode('3d'); }}>{t('hero.show3d')}</button>
          )}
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
