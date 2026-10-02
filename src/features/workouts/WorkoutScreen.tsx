import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { columnSpec } from '@/db/backup/schema';
import type { Exercise } from '@/db/repos/exercise';
import { workoutRepo, WorkoutError, hasPerformedEntry, type CardioPatch, type SetEntry, type SetPatch, type Workout, type WorkoutEntry } from '@/db/repos/workout';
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

/** One queued write: a set patch or a cardio patch, keyed by the row it belongs to. */
type Job = { kind: 'set'; patch: SetPatch } | { kind: 'cardio'; patch: CardioPatch };
type Queued = { job: Job; timer: ReturnType<typeof setTimeout> | null };

function mergeJobs(older: Job, newer: Job | undefined): Job {
  if (!newer) return older;
  return newer.kind === 'set' && older.kind === 'set' ? { kind: 'set', patch: { ...older.patch, ...newer.patch } } : newer.kind === 'cardio' && older.kind === 'cardio' ? { kind: 'cardio', patch: { ...older.patch, ...newer.patch } } : newer;
}

/**
 * Pending edits of the logger, managed in one place: typed values (set fields
 * and cardio fields alike) are debounced per row, merged, and can be flushed
 * (before Finish), cancelled (when the row is removed) or folded into an
 * explicit action ("use plan"). Queued patches and in-flight writes are kept
 * apart: a write takes its patch out of the queue when it starts, so later
 * edits queue afresh and a settled write can never be waited on twice. A
 * failed write puts its patch back underneath anything newer (dirty, no
 * retry timer) and reports it, so Finish cannot proceed over it.
 */
class Autosave {
  private queued = new Map<string, Queued>();
  private inflight = new Map<string, Promise<void>>();
  /** Keys cancelled while a write was in flight: its failure (e.g. the row is gone) is neither re-queued nor reported. */
  private cancelled = new Set<string>();
  constructor(
    private db: Db,
    private onSaved: () => Promise<void>,
    private onError: (e: unknown) => void,
  ) {}

  queueSet(setId: string, patch: SetPatch): void {
    this.queue(setId, { kind: 'set', patch });
  }

  queueCardio(entryId: string, patch: CardioPatch): void {
    this.queue(entryId, { kind: 'cardio', patch });
  }

  private queue(key: string, job: Job): void {
    const prev = this.queued.get(key);
    if (prev?.timer) clearTimeout(prev.timer);
    this.queued.set(key, { job: prev ? mergeJobs(prev.job, job) : job, timer: setTimeout(() => void this.commit(key).then(this.onSaved, () => undefined), AUTOSAVE_MS) });
  }

  private write(key: string, job: Job): Promise<void> {
    return (job.kind === 'set' ? workoutRepo.updateSet(this.db, key, job.patch) : workoutRepo.setCardio(this.db, key, job.patch)).then(() => undefined);
  }

  /** Writes one row's queued patch now (no-op if nothing is queued); waits for that row's in-flight write first. */
  async commit(key: string): Promise<void> {
    const flying = this.inflight.get(key);
    if (flying) {
      await flying.catch(() => undefined);
      return this.commit(key);
    }
    const p = this.queued.get(key);
    if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    this.queued.delete(key);
    const write = this.write(key, p.job);
    this.inflight.set(key, write);
    try {
      await write;
    } catch (e) {
      if (this.cancelled.delete(key)) return;
      const newer = this.queued.get(key);
      if (newer?.timer) clearTimeout(newer.timer);
      this.queued.set(key, { job: mergeJobs(p.job, newer?.job), timer: null });
      this.onError(e);
      throw e;
    } finally {
      this.inflight.delete(key);
    }
  }

  /** Puts a taken patch back (the caller's own write failed), underneath anything typed since; no retry timer, Finish retries it. */
  restoreSet(setId: string, patch: SetPatch): void {
    if (Object.keys(patch).length === 0) return;
    const newer = this.queued.get(setId);
    this.queued.set(setId, { job: mergeJobs({ kind: 'set', patch }, newer?.job), timer: newer?.timer ?? null });
  }

  /** Takes a set's queued patch without writing it (the caller folds it into its own write). */
  takeSet(setId: string): SetPatch {
    const p = this.queued.get(setId);
    if (!p) return {};
    if (p.timer) clearTimeout(p.timer);
    this.queued.delete(setId);
    return p.job.kind === 'set' ? p.job.patch : {};
  }

  /** Forgets a row's queued patch (the row was deleted); an in-flight write for it may fail silently. */
  cancel(key: string): void {
    const p = this.queued.get(key);
    if (p?.timer) clearTimeout(p.timer);
    this.queued.delete(key);
    if (this.inflight.has(key)) this.cancelled.add(key);
  }

  /** Forgets queued fields (their text became invalid after a valid prefix was queued), keeping the rest. Unsent changes only. */
  dropFields(key: string, fields: string[]): void {
    const p = this.queued.get(key);
    if (!p) return;
    const rest = Object.fromEntries(Object.entries(p.job.patch).filter(([k]) => !fields.includes(k)));
    if (Object.keys(rest).length === 0) this.cancel(key);
    else this.queued.set(key, { job: { kind: p.job.kind, patch: rest } as Job, timer: p.timer });
  }

  /** Rows with a queued or in-flight write. */
  get size(): number {
    return new Set([...this.queued.keys(), ...this.inflight.keys()]).size;
  }

  /** Writes everything queued or in flight; throws the first failure after attempting all. */
  async flush(): Promise<void> {
    let failure: unknown = null;
    for (const key of new Set([...this.queued.keys(), ...this.inflight.keys()])) {
      try {
        await this.commit(key);
      } catch (e) {
        failure ??= e;
      }
    }
    if (failure) throw failure;
  }

  /** On unmount: write what is queued without waiting for the screen. */
  flushDetached(): void {
    for (const [key, p] of this.queued) {
      if (p.timer) clearTimeout(p.timer);
      void this.write(key, p.job).catch(() => undefined);
    }
    this.queued.clear();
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
  // While Finish runs, every input and action below is disabled so no edit can slip in between the flush and the completion.
  const [finishing, setFinishing] = useState(false);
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

  const autosave = useRef<Autosave | null>(null);
  if (!autosave.current) autosave.current = new Autosave(db, refresh, (e) => setError(describeError(e)));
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
      if (ex.trackingMode !== 'cardio') {
        // The first set is planned like every later one: from the last session of this exercise, under the same rules.
        const last = await workoutRepo.lastSession(db, ex.id);
        const s = last && last.mode === ex.trackingMode ? suggestNext({ mode: ex.trackingMode, incrementKg: ex.incrementKg, repMin: ex.repMin, repMax: ex.repMax }, last.sets) : null;
        await workoutRepo.addSet(db, entry.id, { setType: 'working', plannedReps: s?.reps ?? null, plannedLoadKg: s?.loadKg ?? null, plannedSeconds: s?.seconds ?? null });
      }
    });
  };

  const complete = async () => {
    setError(null);
    if (invalidFields.current.size > 0) {
      setError(t('workout.errors.invalid_value'));
      return;
    }
    setFinishing(true);
    try {
      // Typed values first (sets and cardio alike); a refused value keeps the workout open.
      // Edits made while the flush ran are flushed too, so nothing on screen is left unsaved.
      for (let round = 0; save.size > 0; round++) {
        if (round === 5) throw new WorkoutError('invalid_value');
        await save.flush();
      }
    } catch (e) {
      if (!error) setError(describeError(e)); // the autosave already reported its own failure
      setFinishing(false);
      await refresh();
      return;
    }
    // Inputs were disabled, but an edit that landed before the disable took effect is caught here.
    if (invalidFields.current.size > 0 || save.size > 0) {
      setError(t('workout.errors.invalid_value'));
      setFinishing(false);
      await refresh();
      return;
    }
    try {
      await workoutRepo.complete(db, w.id);
      navigate('/workouts', { replace: true, state: { finished: true } });
    } catch (e) {
      setError(describeError(e));
      setFinishing(false);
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

      <fieldset disabled={finishing} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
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
      </fieldset>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="row">
        {isDraft && (
          <button type="button" className="cyber-btn" disabled={!hasPerformedEntry(w) || invalidCount > 0 || finishing} onClick={() => void complete()}>{t('workout.finish')}</button>
        )}
        <button type="button" className="cyber-btn ghost" disabled={finishing} onClick={() => void remove()}>{isDraft ? t('workout.discard') : t('common.delete')}</button>
      </div>
      {isDraft && !hasPerformedEntry(w) && <p className="hint">{t('workout.finishHint')}</p>}
      {isDraft && invalidCount > 0 && <p className="hint">{t('workout.invalidFieldsHint')}</p>}
    </div>
  );
}

type Run = (action: () => Promise<void>) => Promise<void>;
type Validity = (fieldId: string, ok: boolean) => void;

function EntryCard({ entry, workout, lang, dob, suggestion, autosave, run, validity }: { entry: WorkoutEntry; workout: Workout; lang: Language; dob: string; suggestion: Suggestion | null; autosave: Autosave; run: Run; validity: Validity }) {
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

  // Pending edits (sets and cardio) are written first: if the store refuses the deletion
  // (completed-workout invariant), what is on screen is still what is stored.
  const removeEntry = () =>
    run(async () => {
      for (const s of entry.sets) await autosave.commit(s.id);
      await autosave.commit(entry.id);
      await workoutRepo.removeEntry(db, entry.id);
      for (const s of entry.sets) autosave.cancel(s.id);
      autosave.cancel(entry.id);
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
        <CardioEditor entry={entry} workoutDate={workout.localDate} dob={dob} lang={lang} autosave={autosave} validity={validity} />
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

function SetRow({ index, set, mode, benchmark, lang, autosave, run, validity }: { index: number; set: SetEntry; mode: TrackingMode; benchmark: boolean; lang: Language; autosave: Autosave; run: Run; validity: Validity }) {
  const { t } = useTranslation();
  const db = useDb();
  const save = (patch: SetPatch) => autosave.queueSet(set.id, patch);
  // Bumped by explicit actions that replace what was typed; the inputs then show the stored value again.
  const [revision, setRevision] = useState(0);
  // While "use plan" writes, this set's fields are disabled: no edit can land between the write and the reset.
  const [planning, setPlanning] = useState(false);
  // A numeric field: a valid value is queued; text that turns invalid afterwards withdraws that field's queued value.
  const num = (field: 'loadKg' | 'reps' | 'seconds') => ({
    fieldId: `${set.id}:${field}`,
    validity,
    revision,
    disabled: planning,
    onChange: (v: number | null) => save({ [field]: v }),
    onInvalid: () => autosave.dropFields(set.id, [field]),
  });

  // "Use plan" is the later, explicit action: it wins over a value typed a moment ago,
  // but other pending fields (RPE, set type) are kept and written in the same update.
  // Whatever happened, the typed values are no longer queued, so the inputs are told
  // to show the stored values (an older autosave acknowledgement cannot do that).
  const usePlan = async () => {
    let applied = false;
    setPlanning(true);
    await run(async () => {
      const typed = autosave.takeSet(set.id);
      try {
        await workoutRepo.updateSet(db, set.id, {
          ...typed,
          ...(set.plannedLoadKg !== null ? { loadKg: set.plannedLoadKg } : {}),
          ...(set.plannedReps !== null ? { reps: set.plannedReps } : {}),
          ...(set.plannedSeconds !== null ? { seconds: set.plannedSeconds } : {}),
        });
        applied = true;
      } catch (e) {
        autosave.restoreSet(set.id, typed); // the typed values stay on screen AND queued
        throw e;
      }
    });
    if (applied) setRevision((r) => r + 1);
    setPlanning(false);
  };

  const removeSet = () =>
    run(async () => {
      await autosave.commit(set.id); // a refused write keeps the set (and its edit) on screen
      await workoutRepo.removeSet(db, set.id);
      autosave.cancel(set.id);
    });

  const toggleExcluded = () => run(() => workoutRepo.updateSet(db, set.id, { excludedFromEstimates: !set.excludedFromEstimates }).then(() => undefined));

  const hasPlan = set.plannedLoadKg !== null || set.plannedReps !== null || set.plannedSeconds !== null;
  const performed = isPerformedSet(mode, set);
  const isHold = mode === 'hold';

  return (
    <div className={`set-row ${performed ? 'performed' : ''}`}>
      <span className="muted">{fmtNum(index + 1, lang)}</span>
      <select className="cyber-input compact" disabled={planning} value={set.setType} aria-label={t('workout.setType')} onChange={(e) => save({ setType: e.target.value as SetType })}>
        {SET_TYPES.map((st) => <option key={st} value={st}>{t(`workout.setTypes.${st}`)}</option>)}
      </select>
      {isHold ? (
        <NumInput value={set.seconds} planned={set.plannedSeconds} lang={lang} label={t('common.sec')} integer max={LIMIT.seconds} {...num('seconds')} />
      ) : (
        <NumInput value={set.loadKg} planned={set.plannedLoadKg} lang={lang} label={t('common.kg')} max={LIMIT.loadKg} {...num('loadKg')} />
      )}
      {!isHold && <NumInput value={set.reps} planned={set.plannedReps} lang={lang} label={t('workout.reps')} integer max={LIMIT.reps} {...num('reps')} />}
      <select className="cyber-input compact" disabled={planning} value={set.rpe ?? ''} aria-label="RPE" onChange={(e) => save({ rpe: e.target.value === '' ? null : Number(e.target.value) })}>
        <option value="">–</option>
        {RPE_VALUES.map((r) => <option key={r} value={r}>{lang === 'fa' ? toPersianDigits(r) : r}</option>)}
      </select>
      <div className="actions">
        {hasPlan && !performed && <button type="button" className="cyber-btn ghost small" disabled={planning} onClick={() => void usePlan()} aria-label={t('workout.usePlan')}>↓ {t('workout.usePlanShort')}</button>}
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
function NumInput({ value, planned, lang, label, integer, min = 0, max = Infinity, fieldId, validity, revision = 0, disabled, onChange, onInvalid }: { value: number | null; planned: number | null; lang: Language; label: string; integer?: boolean; min?: number; max?: number; fieldId?: string; validity?: Validity; revision?: number; disabled?: boolean; onChange: (v: number | null) => void; onInvalid?: () => void }) {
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
  useEffect(() => {
    // An explicit action replaced the typed value: the stored value is authoritative again.
    if (revision === 0) return;
    dirtyRef.current = undefined;
    report(true);
    setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);
  useEffect(() => () => { if (fieldId && validity) validity(fieldId, true); }, [fieldId, validity]);
  return (
    <input
      className="cyber-input compact"
      inputMode={integer ? 'numeric' : 'decimal'}
      dir="ltr"
      aria-label={label}
      disabled={disabled}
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

function CardioEditor({ entry, workoutDate, dob, lang, autosave, validity }: { entry: WorkoutEntry; workoutDate: string; dob: string; lang: Language; autosave: Autosave; validity: Validity }) {
  const { t } = useTranslation();
  const c = entry.cardio;
  // Cardio edits go through the same save manager as set edits: debounced, retried by Finish, never silently lost.
  const save = (patch: CardioPatch) => autosave.queueCardio(entry.id, patch);
  const hrMax = hrMaxTanaka(ageAt(dob, workoutDate));
  const flagged = c?.avgHr !== null && c?.avgHr !== undefined && c.avgHr > hrMax;
  return (
    <div className="sets">
      <div className="set-head"><span>{t('workout.duration')} ({t('common.min')})</span><span>{t('workout.avgHr')} ({t('common.bpm')})</span></div>
      <div className="set-row cardio">
        <NumInput value={c?.durationMin ?? null} planned={c?.plannedDurationMin ?? null} lang={lang} label={t('workout.duration')} min={LIMIT.durationMin[0]} max={LIMIT.durationMin[1]} fieldId={`${entry.id}:duration`} validity={validity} onChange={(v) => save({ durationMin: v })} onInvalid={() => autosave.dropFields(entry.id, ['durationMin'])} />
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
          onChange={(v) => save({ avgHr: v, hrFlag: v !== null && v > hrMax })}
          onInvalid={() => autosave.dropFields(entry.id, ['avgHr', 'hrFlag'])}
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
