import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { workoutRepo, type Workout, type WorkoutSummary } from '@/db/repos/workout';
import { fmtDate, fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';

/** Entry point: continue the open draft, start a new one, repeat a past one, or browse history. */
export function WorkoutsScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const navigate = useNavigate();
  const lang = profile.language;
  const [draft, setDraft] = useState<Workout | null>(null);
  const [history, setHistory] = useState<WorkoutSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const PAGE = 50;
  const location = useLocation();
  const [finished, setFinished] = useState<boolean>(() => Boolean((location.state as { finished?: boolean } | null)?.finished));
  useEffect(() => {
    if (!finished) return;
    window.history.replaceState({}, '');
    const id = setTimeout(() => setFinished(false), 4000);
    return () => clearTimeout(id);
  }, [finished]);

  const refresh = useCallback(async () => {
    const [d, h] = await Promise.all([workoutRepo.getDraft(db), workoutRepo.listCompleted(db, { limit: PAGE })]);
    setDraft(d);
    setHistory(h);
    setHasMore(h.length === PAGE);
  }, [db]);

  const loadMore = async () => {
    const last = history[history.length - 1];
    if (!last) return;
    const next = await workoutRepo.listCompleted(db, { limit: PAGE, before: { localDate: last.localDate, startedAt: last.startedAt } });
    setHistory((h) => [...h, ...next]);
    setHasMore(next.length === PAGE);
  };

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const nowInput = () => ({ localDate: clock.get().today(), tzName: clock.get().timeZone() });

  const startEmpty = async () => {
    const w = await workoutRepo.createDraft(db, nowInput());
    navigate(`/workouts/${w.id}`);
  };

  const repeat = async (id: string) => {
    if (draft && !window.confirm(t('workout.discardDraftFirst'))) return;
    if (draft) await workoutRepo.delete(db, draft.id);
    const w = await workoutRepo.repeat(db, id, nowInput());
    navigate(`/workouts/${w.id}`);
  };

  return (
    <div className="screen stack">
      <h1>{t('workout.title')}</h1>
      <div aria-live="polite" role="status">{finished && <p className="cyber-card quiet" style={{ color: 'var(--ui-text)' }}>{t('workout.finishedToast')}</p>}</div>

      {draft ? (
        <section className="cyber-card stack">
          <h2>{t('workout.draftTitle')}</h2>
          <p className="hint">
            {fmtDate(draft.localDate, profile.reportCalendar, lang)} · {t('workout.entries', { n: fmtNum(draft.entries.length, lang) })}
          </p>
          <Link className="cyber-btn" to={`/workouts/${draft.id}`}>{t('workout.continue')}</Link>
        </section>
      ) : (
        <button type="button" className="cyber-btn" onClick={() => void startEmpty()}>{t('workout.startEmpty')}</button>
      )}

      <Link className="cyber-btn ghost" to="/exercises">{t('exercise.libraryTitle')}</Link>

      <h2>{t('workout.history')}</h2>
      {history.length === 0 && <p className="muted">{t('workout.noHistory')}</p>}
      <ul className="list">
        {history.map((w) => (
          <li key={w.id} className="cyber-card quiet stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong style={{ color: 'var(--ui-text)' }}>{fmtDate(w.localDate, profile.reportCalendar, lang)}</strong>
                <div className="hint">{w.exerciseNames.join(' · ') || t('workout.noExercises')}</div>
                <div className="hint">{t('workout.performedSets', { n: fmtNum(w.performedSets, lang) })}</div>
              </div>
              <div className="row">
                <Link className="cyber-btn ghost" to={`/workouts/${w.id}`}>{t('workout.view')}</Link>
                <button type="button" className="cyber-btn ghost" onClick={() => void repeat(w.id)}>{t('workout.repeat')}</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {hasMore && <button type="button" className="cyber-btn ghost" onClick={() => void loadMore()}>{t('workout.loadMore')}</button>}
    </div>
  );
}
