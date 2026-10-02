import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import type { Exercise } from '@/db/repos/exercise';
import { workoutRepo, WorkoutError, hasPerformedEntry, type SetEntry, type SetPatch, type Workout, type WorkoutEntry } from '@/db/repos/workout';
import { isPerformedSet } from '@/domain/performed';
import { suggestNext, type Suggestion } from '@/domain/progression';
import { parseLocalizedNumber, toPersianDigits } from '@/domain/numberInput';
import type { Language, SetType } from '@/domain/types';
import { fmtDate, fmtNum } from '@/i18n/format';
import { ExercisePicker } from './ExercisePicker';

const RPE_VALUES = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const SET_TYPES: SetType[] = ['working', 'warmup', 'drop', 'backoff'];

/**
 * The logger. Every edit is persisted immediately (draft autosave); the screen
 * re-reads the workout after each write so what you see is what is stored.
 * Planned values (from "repeat") are shown beside the inputs, never copied into
 * actuals until the user taps "use plan".
 */
export function WorkoutScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const lang = profile.language;

  const [w, setW] = useState<Workout | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Record<string, Suggestion | null>>({});

  const refresh = useCallback(async () => {
    if (!id) return;
    const next = await workoutRepo.get(db, id);
    setW(next);
    if (next) {
      const s: Record<string, Suggestion | null> = {};
      for (const e of next.entries) {
        if (e.exercise.trackingMode === 'cardio') continue;
        const last = await workoutRepo.lastSession(db, e.exerciseId, next.status === 'draft' ? undefined : next.localDate);
        s[e.id] = last ? suggestNext({ mode: e.exercise.trackingMode, incrementKg: e.exercise.incrementKg, repMin: e.exercise.repMin, repMax: e.exercise.repMax }, last.sets) : null;
      }
      setSuggestions(s);
    }
  }, [db, id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (w === undefined) return <div className="screen"><p>{t('common.loading')}</p></div>;
  if (w === null) return <div className="screen"><p>{t('workout.notFound')}</p></div>;

  const isDraft = w.status === 'draft';

  const addExercise = async (ex: Exercise) => {
    setPicking(false);
    const entry = await workoutRepo.addEntry(db, w.id, ex.id);
    if (ex.trackingMode !== 'cardio') await workoutRepo.addSet(db, entry.id, { setType: 'working' });
    await refresh();
  };

  const complete = async () => {
    setError(null);
    try {
      await workoutRepo.complete(db, w.id);
      navigate('/workouts', { replace: true, state: { finished: true } });
    } catch (e) {
      setError(e instanceof WorkoutError ? t(`workout.errors.${e.code}`) : String(e));
    }
  };

  const remove = async () => {
    if (!window.confirm(t(isDraft ? 'workout.confirmDiscard' : 'workout.confirmDelete'))) return;
    await workoutRepo.delete(db, w.id);
    navigate('/workouts', { replace: true });
  };

  return (
    <div className="screen stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>{isDraft ? t('workout.logging') : t('workout.completedTitle')}</h1>
        <span className="hint">{fmtDate(w.localDate, profile.reportCalendar, lang)}</span>
      </div>
      {w.sourceWorkoutId && <p className="hint">{t('workout.repeatedFrom')}</p>}

      {w.entries.map((entry) => (
        <EntryCard key={entry.id} entry={entry} lang={lang} editable suggestion={suggestions[entry.id] ?? null} onChange={refresh} />
      ))}

      {picking ? (
        <ExercisePicker onPick={(ex) => void addExercise(ex)} onClose={() => setPicking(false)} />
      ) : (
        <button type="button" className="cyber-btn ghost" onClick={() => setPicking(true)}>{t('workout.addExercise')}</button>
      )}

      <div className="field">
        <label htmlFor="wo-notes">{t('workout.notes')}</label>
        <textarea id="wo-notes" className="cyber-input" rows={2} defaultValue={w.notes ?? ''} onBlur={(e) => void workoutRepo.setNotes(db, w.id, e.target.value.trim() || null)} />
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="row">
        {isDraft && (
          <button type="button" className="cyber-btn" disabled={!hasPerformedEntry(w)} onClick={() => void complete()}>{t('workout.finish')}</button>
        )}
        <button type="button" className="cyber-btn ghost" onClick={() => void remove()}>{isDraft ? t('workout.discard') : t('common.delete')}</button>
      </div>
      {isDraft && !hasPerformedEntry(w) && <p className="hint">{t('workout.finishHint')}</p>}
    </div>
  );
}

function EntryCard({ entry, lang, editable, suggestion, onChange }: { entry: WorkoutEntry; lang: Language; editable: boolean; suggestion: Suggestion | null; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const db = useDb();
  const mode = entry.exercise.trackingMode;

  const addSet = async () => {
    const last = entry.sets[entry.sets.length - 1];
    await workoutRepo.addSet(db, entry.id, {
      setType: 'working',
      plannedReps: last?.plannedReps ?? suggestion?.reps ?? null,
      plannedLoadKg: last?.plannedLoadKg ?? suggestion?.loadKg ?? null,
      plannedSeconds: last?.plannedSeconds ?? suggestion?.seconds ?? null,
    });
    await onChange();
  };

  return (
    <section className="cyber-card quiet stack entry">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>{entry.exercise.name}</h3>
        {editable && (
          <button type="button" className="cyber-btn ghost small" aria-label={t('workout.removeExercise')} onClick={() => void workoutRepo.removeEntry(db, entry.id).then(onChange)}>✕</button>
        )}
      </div>
      {suggestion && (
        <p className="hint">
          {t('workout.suggestion')}: {describeSuggestion(suggestion, lang, t, mode === 'hold')} · <span className="muted">{t(`workout.rules.${suggestion.rule}`)}</span>
        </p>
      )}

      {mode === 'cardio' ? (
        <CardioEditor entry={entry} lang={lang} onChange={onChange} />
      ) : (
        <>
          <div className="sets">
            <div className="set-head">
              <span>#</span>
              <span>{t('workout.setType')}</span>
              <span>{mode === 'hold' ? t('common.sec') : mode === 'assisted' ? t('workout.assistKg') : mode === 'bodyweight' ? t('workout.addedKg') : t('common.kg')}</span>
              {mode !== 'hold' && <span>{t('workout.reps')}</span>}
              <span>RPE</span>
              <span />
            </div>
            {entry.sets.map((s, i) => (
              <SetRow key={s.id} index={i} set={s} mode={mode} lang={lang} onChange={onChange} />
            ))}
          </div>
          {editable && <button type="button" className="cyber-btn ghost" onClick={() => void addSet()}>{t('workout.addSet')}</button>}
          <p className="hint">{t('workout.rpeHelp')}</p>
        </>
      )}
    </section>
  );
}

function SetRow({ index, set, mode, lang, onChange }: { index: number; set: SetEntry; mode: string; lang: Language; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const db = useDb();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<SetPatch>({});

  const save = (patch: SetPatch) => {
    pending.current = { ...pending.current, ...patch };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const p = pending.current;
      pending.current = {};
      void workoutRepo.updateSet(db, set.id, p).then(onChange);
    }, 300);
  };

  const usePlan = async () => {
    await workoutRepo.updateSet(db, set.id, {
      ...(set.plannedLoadKg !== null ? { loadKg: set.plannedLoadKg } : {}),
      ...(set.plannedReps !== null ? { reps: set.plannedReps } : {}),
      ...(set.plannedSeconds !== null ? { seconds: set.plannedSeconds } : {}),
    });
    await onChange();
  };

  const hasPlan = set.plannedLoadKg !== null || set.plannedReps !== null || set.plannedSeconds !== null;
  const performed = isPerformedSet(mode as never, set);
  const isHold = mode === 'hold';

  return (
    <div className={`set-row ${performed ? 'performed' : ''}`}>
      <span className="muted">{fmtNum(index + 1, lang)}</span>
      <select className="cyber-input compact" value={set.setType} aria-label={t('workout.setType')} onChange={(e) => save({ setType: e.target.value as SetType })}>
        {SET_TYPES.map((st) => <option key={st} value={st}>{t(`workout.setTypes.${st}`)}</option>)}
      </select>
      {isHold ? (
        <NumInput value={set.seconds} planned={set.plannedSeconds} lang={lang} label={t('common.sec')} onChange={(v) => save({ seconds: v })} />
      ) : (
        <NumInput value={set.loadKg} planned={set.plannedLoadKg} lang={lang} label={t('common.kg')} onChange={(v) => save({ loadKg: v })} />
      )}
      {!isHold && <NumInput value={set.reps} planned={set.plannedReps} lang={lang} label={t('workout.reps')} onChange={(v) => save({ reps: v })} />}
      <select className="cyber-input compact" value={set.rpe ?? ''} aria-label="RPE" onChange={(e) => save({ rpe: e.target.value === '' ? null : Number(e.target.value) })}>
        <option value="">–</option>
        {RPE_VALUES.map((r) => <option key={r} value={r}>{lang === 'fa' ? toPersianDigits(r) : r}</option>)}
      </select>
      <div className="row">
        {hasPlan && !performed && <button type="button" className="cyber-btn ghost small" onClick={() => void usePlan()} aria-label={t('workout.usePlan')}>↓ {t('workout.usePlanShort')}</button>}
        <button type="button" className="cyber-btn ghost small" aria-label={t('workout.removeSet')} onClick={() => void workoutRepo.removeSet(db, set.id).then(onChange)}>✕</button>
      </div>
    </div>
  );
}

/** Compact numeric input: shows the planned value as placeholder, accepts Persian digits. */
function NumInput({ value, planned, lang, label, onChange }: { value: number | null; planned: number | null; lang: Language; label: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : lang === 'fa' ? toPersianDigits(value) : String(value));
  useEffect(() => {
    setText(value === null ? '' : lang === 'fa' ? toPersianDigits(value) : String(value));
  }, [value, lang]);
  return (
    <input
      className="cyber-input compact"
      inputMode="decimal"
      dir="ltr"
      aria-label={label}
      placeholder={planned === null ? '' : lang === 'fa' ? toPersianDigits(planned) : String(planned)}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseLocalizedNumber(e.target.value);
        if (n !== null || e.target.value.trim() === '') onChange(n);
      }}
    />
  );
}

function CardioEditor({ entry, lang, onChange }: { entry: WorkoutEntry; lang: Language; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const db = useDb();
  const c = entry.cardio;
  return (
    <div className="sets">
      <div className="set-head"><span>{t('workout.duration')} ({t('common.min')})</span><span>{t('workout.avgHr')} ({t('common.bpm')})</span></div>
      <div className="set-row cardio">
        <NumInput value={c?.durationMin ?? null} planned={c?.plannedDurationMin ?? null} lang={lang} label={t('workout.duration')} onChange={(v) => void workoutRepo.setCardio(db, entry.id, { durationMin: v }).then(onChange)} />
        <NumInput value={c?.avgHr ?? null} planned={null} lang={lang} label={t('workout.avgHr')} onChange={(v) => void workoutRepo.setCardio(db, entry.id, { avgHr: v === null ? null : Math.round(v) }).then(onChange)} />
      </div>
      <p className="hint">{t('workout.avgHrHint')}</p>
    </div>
  );
}

function describeSuggestion(s: Suggestion, lang: Language, t: (k: string) => string, hold: boolean): string {
  if (hold) return `${fmtNum(s.seconds ?? null, lang)} ${t('common.sec')}`;
  return `${fmtNum(s.loadKg ?? null, lang, 1)} ${t('common.kg')} × ${fmtNum(s.reps ?? null, lang)}`;
}
