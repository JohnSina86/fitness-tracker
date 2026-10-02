import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { columnSpec } from '@/db/backup/schema';
import type { Exercise } from '@/db/repos/exercise';
import { workoutRepo, WorkoutError, hasPerformedEntry, type SetEntry, type SetPatch, type Workout, type WorkoutEntry } from '@/db/repos/workout';
import type { Db } from '@/db/types';
import { isPerformedSet } from '@/domain/performed';
import { suggestNext, type Suggestion } from '@/domain/progression';
import { parseLocalizedNumber, toPersianDigits } from '@/domain/numberInput';
import { ageAt, hrMaxTanaka } from '@/domain/trimp';
import type { Language, SetType, TrackingMode } from '@/domain/types';
import { fmtDate, fmtNum } from '@/i18n/format';
import { ExercisePicker } from './ExercisePicker';

const RPE_VALUES = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const SET_TYPES: SetType[] = ['working', 'warmup', 'drop', 'backoff'];
const AUTOSAVE_MS = 300;
/** Input limits come from the same column specs the store and the backup validator use. */
const LIMIT = {
  loadKg: columnSpec('set_entry', 'load_kg').range![1],
  reps: columnSpec('set_entry', 'reps').range![1],
  seconds: columnSpec('set_entry', 'seconds').range![1],
  durationMin: columnSpec('cardio_entry', 'duration_min').range!,
  avgHr: columnSpec('cardio_entry', 'avg_hr').range!,
};

/**
 * Pending set edits, managed in one place: typed values are debounced per set,
 * merged, and can be flushed (before Finish), cancelled (when the set is
 * removed) or folded into an explicit action ("use plan"). Failures surface
 * through `onError` instead of vanishing in a timer.
 */
class SetAutosave {
  private pending = new Map<string, { timer: ReturnType<typeof setTimeout> | null; patch: SetPatch; inflight?: Promise<void> }>();
  constructor(
    private db: Db,
    private onSaved: () => Promise<void>,
    private onError: (e: unknown) => void,
  ) {}

  queue(setId: string, patch: SetPatch): void {
    const prev = this.pending.get(setId);
    if (prev?.timer) clearTimeout(prev.timer);
    const merged = { ...prev?.patch, ...patch };
    this.pending.set(setId, { patch: merged, timer: setTimeout(() => void this.commit(setId).then(this.onSaved, () => undefined), AUTOSAVE_MS) });
  }

  /**
   * Writes one set's pending patch now (no-op if nothing is pending). A
   * refused or failed write keeps the patch pending (dirty, no retry timer),
   * reports it, and rethrows so Finish cannot proceed over it.
   */
  async commit(setId: string): Promise<void> {
    const p = this.pending.get(setId);
    if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    // One write per set at a time: a flush that meets an in-flight write waits for it, then re-checks.
    if (p.inflight) {
      await p.inflight.catch(() => undefined);
      return this.commit(setId);
    }
    const write = workoutRepo.updateSet(this.db, setId, p.patch).then(() => undefined);
    p.inflight = write;
    try {
      await write;
      if (this.pending.get(setId) === p) this.pending.delete(setId);
    } catch (e) {
      // Keep the rejected patch only if nothing newer replaced or cancelled it meanwhile.
      if (this.pending.get(setId) === p) this.pending.set(setId, { patch: p.patch, timer: null });
      this.onError(e);
      throw e;
    }
  }

  /** Takes a set's pending patch without writing it (the caller folds it into its own write). */
  take(setId: string): SetPatch {
    const p = this.pending.get(setId);
    if (!p) return {};
    if (p.timer) clearTimeout(p.timer);
    this.pending.delete(setId);
    return p.patch;
  }

  cancel(setId: string): void {
    this.take(setId);
  }

  /** Forgets one queued field (the text became invalid after a valid prefix was queued), keeping the rest. */
  dropField(setId: string, field: keyof SetPatch): void {
    const p = this.pending.get(setId);
    if (!p || !(field in p.patch)) return;
    const { [field]: _dropped, ...rest } = p.patch;
    if (Object.keys(rest).length === 0) this.cancel(setId);
    else this.pending.set(setId, { ...p, patch: rest });
  }

  /** Writes everything pending; throws the first failure after attempting all. */
  async flush(): Promise<void> {
    let failure: unknown = null;
    for (const id of [...this.pending.keys()]) {
      try {
        await this.commit(id);
      } catch (e) {
        failure ??= e;
      }
    }
    if (failure) throw failure;
  }

  /** On unmount: write what is pending without waiting for the screen. */
  flushDetached(): void {
    for (const [id, p] of this.pending) {
      if (p.timer) clearTimeout(p.timer);
      void workoutRepo.updateSet(this.db, id, p.patch).catch(() => undefined);
    }
    this.pending.clear();
  }
}

/**
 * The logger. Every edit is persisted (draft autosave); the screen re-reads the
 * workout after each write so what you see is what is stored. Planned values
 * (from "repeat") are shown beside the inputs, never copied into actuals until
 * the user taps "use plan".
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
  // Fields whose current text cannot be stored; Finish waits for them (what the screen shows must be what is saved).
  const invalidFields = useRef(new Set<string>());
  const [invalidCount, setInvalidCount] = useState(0);
  const validity: Validity = useCallback((id, ok) => {
    const set = invalidFields.current;
    if (ok) set.delete(id);
    else set.add(id);
    setInvalidCount(set.size);
  }, []);

  const describeError = useCallback((e: unknown) => (e instanceof WorkoutError ? t(`workout.errors.${e.code}`) : String(e)), [t]);

  const refresh = useCallback(async () => {
    if (!id) return;
    const next = await workoutRepo.get(db, id);
    setW(next);
    if (next) {
      const s: Record<string, Suggestion | null> = {};
      for (const e of next.entries) {
        if (e.exercise.trackingMode === 'cardio') continue;
        const last = await workoutRepo.lastSession(db, e.exerciseId, next.status === 'draft' ? undefined : next.localDate);
        // A suggestion only applies when the last session was logged under the same tracking mode.
        s[e.id] = last && last.mode === e.exercise.trackingMode ? suggestNext({ mode: e.exercise.trackingMode, incrementKg: e.exercise.incrementKg, repMin: e.exercise.repMin, repMax: e.exercise.repMax }, last.sets) : null;
      }
      setSuggestions(s);
    }
  }, [db, id]);

  const autosave = useRef<SetAutosave | null>(null);
  if (!autosave.current) autosave.current = new SetAutosave(db, refresh, (e) => setError(describeError(e)));
  useEffect(() => {
    const a = autosave.current!;
    return () => a.flushDetached();
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (w === undefined) return <div className="screen"><p>{t('common.loading')}</p></div>;
  if (w === null) return <div className="screen"><p>{t('workout.notFound')}</p></div>;

  const isDraft = w.status === 'draft';
  const save = autosave.current;

  const guarded = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(describeError(e));
    }
    await refresh();
  };

  const addExercise = (ex: Exercise) => {
    setPicking(false);
    void guarded(async () => {
      const entry = await workoutRepo.addEntry(db, w.id, ex.id);
      if (ex.trackingMode !== 'cardio') await workoutRepo.addSet(db, entry.id, { setType: 'working' });
    });
  };

  const complete = async () => {
    setError(null);
    if (invalidFields.current.size > 0) {
      setError(t('workout.errors.invalid_value'));
      return;
    }
    try {
      await save.flush(); // typed values first; a refused value keeps the workout open
    } catch {
      await refresh(); // the error line is already set by the autosave
      return;
    }
    try {
      await workoutRepo.complete(db, w.id);
      navigate('/workouts', { replace: true, state: { finished: true } });
    } catch (e) {
      setError(describeError(e));
      await refresh();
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
        <EntryCard key={entry.id} entry={entry} workout={w} lang={lang} dob={profile.dob} suggestion={suggestions[entry.id] ?? null} autosave={save} run={guarded} validity={validity} />
      ))}

      {picking ? (
        <ExercisePicker onPick={addExercise} onClose={() => setPicking(false)} />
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
          <button type="button" className="cyber-btn" disabled={!hasPerformedEntry(w) || invalidCount > 0} onClick={() => void complete()}>{t('workout.finish')}</button>
        )}
        <button type="button" className="cyber-btn ghost" onClick={() => void remove()}>{isDraft ? t('workout.discard') : t('common.delete')}</button>
      </div>
      {isDraft && !hasPerformedEntry(w) && <p className="hint">{t('workout.finishHint')}</p>}
      {isDraft && invalidCount > 0 && <p className="hint">{t('workout.invalidFieldsHint')}</p>}
    </div>
  );
}

type Run = (action: () => Promise<void>) => Promise<void>;
type Validity = (fieldId: string, ok: boolean) => void;

function EntryCard({ entry, workout, lang, dob, suggestion, autosave, run, validity }: { entry: WorkoutEntry; workout: Workout; lang: Language; dob: string; suggestion: Suggestion | null; autosave: SetAutosave; run: Run; validity: Validity }) {
  const { t } = useTranslation();
  const db = useDb();
  const mode = entry.exercise.trackingMode;

  const addSet = () =>
    run(async () => {
      const last = entry.sets[entry.sets.length - 1];
      await workoutRepo.addSet(db, entry.id, {
        setType: 'working',
        plannedReps: last?.plannedReps ?? suggestion?.reps ?? null,
        plannedLoadKg: last?.plannedLoadKg ?? suggestion?.loadKg ?? null,
        plannedSeconds: last?.plannedSeconds ?? suggestion?.seconds ?? null,
      });
    });

  const removeEntry = () =>
    run(async () => {
      for (const s of entry.sets) autosave.cancel(s.id);
      await workoutRepo.removeEntry(db, entry.id);
    });

  return (
    <section className="cyber-card quiet stack entry">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>{entry.exercise.name}</h3>
        <button type="button" className="cyber-btn ghost small" aria-label={t('workout.removeExercise')} onClick={() => void removeEntry()}>✕</button>
      </div>
      {suggestion && (
        <p className="hint">
          {t('workout.suggestion')}: {describeSuggestion(suggestion, lang, t, mode === 'hold')} · <span className="muted">{t(`workout.rules.${suggestion.rule}`)}</span>
        </p>
      )}

      {mode === 'cardio' ? (
        <CardioEditor entry={entry} workoutDate={workout.localDate} dob={dob} lang={lang} run={run} validity={validity} />
      ) : (
        <>
          <div className="sets">
            <div className="set-head">
              <span>#</span>
              <span>{t('workout.setType')}</span>
              <span>{mode === 'hold' ? t('common.sec') : mode === 'assisted' ? t('workout.assistKg') : mode === 'bodyweight' ? t('workout.addedKg') : t('common.kg')}</span>
              {mode !== 'hold' && <span>{t('workout.reps')}</span>}
              <span>RPE</span>
            </div>
            {entry.sets.map((s, i) => (
              <SetRow key={s.id} index={i} set={s} mode={mode} benchmark={entry.exercise.benchmark !== null} lang={lang} autosave={autosave} run={run} validity={validity} />
            ))}
          </div>
          <button type="button" className="cyber-btn ghost" onClick={() => void addSet()}>{t('workout.addSet')}</button>
          <p className="hint">{t('workout.rpeHelp')}</p>
        </>
      )}
    </section>
  );
}

function SetRow({ index, set, mode, benchmark, lang, autosave, run, validity }: { index: number; set: SetEntry; mode: TrackingMode; benchmark: boolean; lang: Language; autosave: SetAutosave; run: Run; validity: Validity }) {
  const { t } = useTranslation();
  const db = useDb();
  const save = (patch: SetPatch) => autosave.queue(set.id, patch);
  // A numeric field: a valid value is queued; text that turns invalid afterwards withdraws that field's queued value.
  const num = (field: 'loadKg' | 'reps' | 'seconds') => ({
    fieldId: `${set.id}:${field}`,
    validity,
    onChange: (v: number | null) => save({ [field]: v }),
    onInvalid: () => autosave.dropField(set.id, field),
  });

  // "Use plan" is the later, explicit action: it wins over a value typed a moment ago,
  // but other pending fields (RPE, set type) are kept and written in the same update.
  const usePlan = () =>
    run(async () => {
      const typed = autosave.take(set.id);
      await workoutRepo.updateSet(db, set.id, {
        ...typed,
        ...(set.plannedLoadKg !== null ? { loadKg: set.plannedLoadKg } : {}),
        ...(set.plannedReps !== null ? { reps: set.plannedReps } : {}),
        ...(set.plannedSeconds !== null ? { seconds: set.plannedSeconds } : {}),
      });
    });

  const removeSet = () =>
    run(async () => {
      autosave.cancel(set.id);
      await workoutRepo.removeSet(db, set.id);
    });

  const toggleExcluded = () => run(() => workoutRepo.updateSet(db, set.id, { excludedFromEstimates: !set.excludedFromEstimates }).then(() => undefined));

  const hasPlan = set.plannedLoadKg !== null || set.plannedReps !== null || set.plannedSeconds !== null;
  const performed = isPerformedSet(mode, set);
  const isHold = mode === 'hold';

  return (
    <div className={`set-row ${performed ? 'performed' : ''}`}>
      <span className="muted">{fmtNum(index + 1, lang)}</span>
      <select className="cyber-input compact" value={set.setType} aria-label={t('workout.setType')} onChange={(e) => save({ setType: e.target.value as SetType })}>
        {SET_TYPES.map((st) => <option key={st} value={st}>{t(`workout.setTypes.${st}`)}</option>)}
      </select>
      {isHold ? (
        <NumInput value={set.seconds} planned={set.plannedSeconds} lang={lang} label={t('common.sec')} integer max={LIMIT.seconds} {...num('seconds')} />
      ) : (
        <NumInput value={set.loadKg} planned={set.plannedLoadKg} lang={lang} label={t('common.kg')} max={LIMIT.loadKg} {...num('loadKg')} />
      )}
      {!isHold && <NumInput value={set.reps} planned={set.plannedReps} lang={lang} label={t('workout.reps')} integer max={LIMIT.reps} {...num('reps')} />}
      <select className="cyber-input compact" value={set.rpe ?? ''} aria-label="RPE" onChange={(e) => save({ rpe: e.target.value === '' ? null : Number(e.target.value) })}>
        <option value="">–</option>
        {RPE_VALUES.map((r) => <option key={r} value={r}>{lang === 'fa' ? toPersianDigits(r) : r}</option>)}
      </select>
      <div className="actions">
        {hasPlan && !performed && <button type="button" className="cyber-btn ghost small" onClick={() => void usePlan()} aria-label={t('workout.usePlan')}>↓ {t('workout.usePlanShort')}</button>}
        {benchmark && performed && set.setType === 'working' && (
          <button type="button" className={`cyber-btn ghost small ${set.excludedFromEstimates ? 'active' : ''}`} aria-pressed={set.excludedFromEstimates} title={t('workout.excludeFromEstimates')} aria-label={t('workout.excludeFromEstimates')} onClick={() => void toggleExcluded()}>
            {set.excludedFromEstimates ? t('workout.excludedShort') : t('workout.excludeShort')}
          </button>
        )}
        <button type="button" className="cyber-btn ghost small" aria-label={t('workout.removeSet')} onClick={() => void removeSet()}>✕</button>
      </div>
    </div>
  );
}

/**
 * Compact numeric input: shows the planned value as placeholder, accepts
 * Persian digits. A value the store would refuse (negative, or a fraction
 * where an integer is required) is marked invalid and never sent, so the
 * field cannot show as recorded what was not saved.
 */
function NumInput({ value, planned, lang, label, integer, min = 0, max = Infinity, fieldId, validity, onChange, onInvalid }: { value: number | null; planned: number | null; lang: Language; label: string; integer?: boolean; min?: number; max?: number; fieldId?: string; validity?: Validity; onChange: (v: number | null) => void; onInvalid?: () => void }) {
  const { t } = useTranslation();
  const fmt = (v: number | null) => (v === null ? '' : lang === 'fa' ? toPersianDigits(v) : String(v));
  const [text, setText] = useState(fmt(value));
  const [invalid, setInvalid] = useState(false);
  const invalidRef = useRef(false);
  // What the user last typed (parsed) and is waiting to see stored; null when nothing is pending.
  const dirtyRef = useRef<number | null | undefined>(undefined);
  const report = (ok: boolean) => {
    invalidRef.current = !ok;
    setInvalid(!ok);
    if (fieldId && validity) validity(fieldId, ok);
  };
  useEffect(() => {
    // A stored value may replace the text only when it IS what the user last typed
    // (acknowledgement). An older write landing after a newer edit, or any value
    // while the text is invalid, must not erase what is on screen.
    if (invalidRef.current) return;
    if (dirtyRef.current !== undefined) {
      if (value !== dirtyRef.current) return;
      dirtyRef.current = undefined;
    }
    setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, lang]);
  useEffect(() => () => { if (fieldId && validity) validity(fieldId, true); }, [fieldId, validity]);
  return (
    <input
      className="cyber-input compact"
      inputMode={integer ? 'numeric' : 'decimal'}
      dir="ltr"
      aria-label={label}
      aria-invalid={invalid || undefined}
      title={invalid ? (integer ? t('workout.wholeNumber') : t('workout.invalidNumber')) : undefined}
      placeholder={fmt(planned)}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value.trim() === '') {
          report(true);
          dirtyRef.current = null;
          onChange(null);
          return;
        }
        const n = parseLocalizedNumber(e.target.value);
        const ok = n !== null && n >= min && n <= max && (!integer || Number.isInteger(n));
        report(ok);
        if (ok) {
          dirtyRef.current = n;
          onChange(n);
        } else onInvalid?.();
      }}
    />
  );
}

function CardioEditor({ entry, workoutDate, dob, lang, run, validity }: { entry: WorkoutEntry; workoutDate: string; dob: string; lang: Language; run: Run; validity: Validity }) {
  const { t } = useTranslation();
  const db = useDb();
  const c = entry.cardio;
  const hrMax = hrMaxTanaka(ageAt(dob, workoutDate));
  const flagged = c?.avgHr !== null && c?.avgHr !== undefined && c.avgHr > hrMax;
  return (
    <div className="sets">
      <div className="set-head"><span>{t('workout.duration')} ({t('common.min')})</span><span>{t('workout.avgHr')} ({t('common.bpm')})</span></div>
      <div className="set-row cardio">
        <NumInput value={c?.durationMin ?? null} planned={c?.plannedDurationMin ?? null} lang={lang} label={t('workout.duration')} min={LIMIT.durationMin[0]} max={LIMIT.durationMin[1]} fieldId={`${entry.id}:duration`} validity={validity} onChange={(v) => void run(() => workoutRepo.setCardio(db, entry.id, { durationMin: v }).then(() => undefined))} />
        <NumInput
          value={c?.avgHr ?? null}
          planned={null}
          lang={lang}
          label={t('workout.avgHr')}
          integer
          min={LIMIT.avgHr[0]}
          max={LIMIT.avgHr[1]}
          fieldId={`${entry.id}:avgHr`}
          validity={validity}
          onChange={(v) => void run(() => workoutRepo.setCardio(db, entry.id, { avgHr: v, hrFlag: v !== null && v > hrMax }).then(() => undefined))}
        />
      </div>
      {flagged && <p className="hint" role="status">{t('workout.hrFlagged', { max: fmtNum(Math.round(hrMax), lang) })}</p>}
      <p className="hint">{t('workout.avgHrHint')}</p>
    </div>
  );
}

function describeSuggestion(s: Suggestion, lang: Language, t: (k: string) => string, hold: boolean): string {
  if (hold) return `${fmtNum(s.seconds ?? null, lang)} ${t('common.sec')}`;
  return `${fmtNum(s.loadKg ?? null, lang, 1)} ${t('common.kg')} × ${fmtNum(s.reps ?? null, lang)}`;
}
