import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { ScaleField } from '@/app/components/ScaleField';
import { StepperField } from '@/app/components/StepperField';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { checkinRepo, CHECKIN_FIELDS, isCheckinComplete, type CheckinFields } from '@/db/repos/checkin';
import { addDays, isLocalDate } from '@/domain/calendar';
import { POLICY } from '@/domain/policy';
import { fmtDate, fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';
import { onCheckinSaved } from '@/platform/notifications';

const EMPTY: CheckinFields = { sleepH: null, napH: null, waterL: null, weightKg: null, stress: null, intake: null };

/**
 * Daily lifestyle check-in. Every field is optional and saved as given; missing
 * stays missing. Each field's observation period is in its label.
 */
export function CheckinScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const lang = profile.language;
  // "Today" is state, not a per-render read: a screen left open across midnight (or resumed the next
  // day) keeps showing the day being edited until nothing is dirty, then follows the new date.
  const [today, setToday] = useState(() => clock.get().today());
  const dirtyRef = useRef(false);
  useEffect(() => {
    const tick = () => {
      const t = clock.get().today();
      if (t !== today && !dirtyRef.current) setToday(t);
    };
    document.addEventListener('visibilitychange', tick);
    const id = setInterval(tick, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', tick);
      clearInterval(id);
    };
  }, [today]);

  const [params, setParams] = useSearchParams();
  const dateParam = params.get('date');
  const date = dateParam && isLocalDate(dateParam) && dateParam <= today ? dateParam : today;
  const setDate = (d: string) => setParams(d === today ? {} : { date: d }, { replace: true });

  const [fields, setFields] = useState<CheckinFields>(EMPTY);
  const [saved, setSaved] = useState<CheckinFields | null>(null);
  const [lastWeight, setLastWeight] = useState<number | null>(null);
  /** Date whose data is currently shown; differs from `date` while a load is in flight. */
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const loadSeq = useRef(0);
  const loading = loadedDate !== date;

  // Results are bound to the date they were requested for; stale loads are discarded.
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const target = date;
    setLoadedDate(null);
    const [c, lw] = await Promise.all([checkinRepo.get(db, target), checkinRepo.latestWeightBefore(db, target, 30)]);
    if (seq !== loadSeq.current) return;
    const f: CheckinFields = c ? { sleepH: c.sleepH, napH: c.napH, waterL: c.waterL, weightKg: c.weightKg, stress: c.stress, intake: c.intake } : EMPTY;
    setFields(f);
    setSaved(c ? f : null);
    setLastWeight(lw);
    setConfirming(false);
    setStatus('idle');
    setLoadedDate(target);
  }, [db, date]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof CheckinFields>(k: K, v: CheckinFields[K]) => {
    setFields((f) => ({ ...f, [k]: v }));
    setStatus('idle');
    setConfirming(false);
  };

  const C = POLICY.checkin.confirm;
  const unusual = useMemo(() => {
    const out: string[] = [];
    if (fields.sleepH !== null && fields.sleepH > C.sleepAbove) out.push(t('checkin.unusual.sleep', { h: fmtNum(fields.sleepH, lang, 1) }));
    if (fields.napH !== null && fields.napH > C.napAbove) out.push(t('checkin.unusual.nap', { h: fmtNum(fields.napH, lang, 1) }));
    if (fields.waterL !== null && fields.waterL > C.waterAbove) out.push(t('checkin.unusual.water', { l: fmtNum(fields.waterL, lang, 2) }));
    if (fields.weightKg !== null && lastWeight !== null && Math.abs(fields.weightKg - lastWeight) > C.weightDeltaKg) {
      out.push(t('checkin.unusual.weight', { kg: fmtNum(fields.weightKg, lang, 1), last: fmtNum(lastWeight, lang, 1) }));
    }
    return out;
  }, [fields, lastWeight, lang, t, C]);

  const dirty = CHECKIN_FIELDS.some((k) => fields[k] !== (saved ? saved[k] : null));
  dirtyRef.current = dirty;
  const filled = CHECKIN_FIELDS.filter((k) => fields[k] !== null).length;

  const save = async (force = false) => {
    if (loading || status === 'saving') return;
    if (unusual.length && !force) {
      setConfirming(true);
      return;
    }
    const target = loadedDate!;
    const snapshot = fields;
    const seqAtStart = loadSeq.current; // bumps on every date change / reload
    setStatus('saving');
    const c = await checkinRepo.upsert(db, target, snapshot);
    if (target === today) await onCheckinSaved(db, profile, isCheckinComplete(c));
    // The screen may have moved to another date (or reloaded) meanwhile: then this
    // completion belongs to an obsolete generation and must not touch the UI.
    if (loadSeq.current !== seqAtStart) return;
    setSaved(snapshot);
    setStatus((s) => (s === 'saving' ? 'saved' : s));
    setConfirming(false);
  };

  return (
    <div className="screen stack">
      <h1>{t('checkin.title')}</h1>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="cyber-btn ghost" onClick={() => setDate(addDays(date, -1))} aria-label={t('checkin.prevDay')}>
          ‹
        </button>
        <strong style={{ color: 'var(--ui-text)' }}>{date === today ? t('checkin.today') : fmtDate(date, profile.reportCalendar, lang)}</strong>
        <button type="button" className="cyber-btn ghost" onClick={() => setDate(addDays(date, 1))} disabled={date >= today} aria-label={t('checkin.nextDay')}>
          ›
        </button>
      </div>

      <p className="muted" aria-live="polite">
        {status === 'saved'
          ? t('checkin.savedStatus')
          : isCheckinComplete(fields)
            ? t('checkin.complete')
            : t('checkin.progress', { n: fmtNum(filled, lang), total: fmtNum(CHECKIN_FIELDS.length, lang) })}
      </p>

      {loading ? (
        <p>{t('common.loading')}</p>
      ) : (
        <>
          <section className="cyber-card quiet stack">
            <StepperField label={t('checkin.sleep')} hint={t('checkin.sleepHint')} unit={t('common.h')} lang={lang} value={fields.sleepH} onChange={(v) => set('sleepH', v)} step={0.5} min={0} max={POLICY.checkin.hard.sleepMax} start={7} />
            <StepperField label={t('checkin.nap')} hint={t('checkin.napHint')} unit={t('common.h')} lang={lang} value={fields.napH} onChange={(v) => set('napH', v)} step={0.5} min={0} max={POLICY.checkin.hard.napMax} start={0} />
          </section>

          <section className="cyber-card quiet stack">
            <StepperField label={t('checkin.water')} hint={t('checkin.waterHint')} unit={t('common.l')} lang={lang} value={fields.waterL} onChange={(v) => set('waterL', v)} step={0.25} min={0} max={POLICY.checkin.hard.waterMax} decimals={2} start={0} />
            <ScaleField label={t('checkin.intake')} lang={lang} value={fields.intake} onChange={(v) => set('intake', v)} anchors={{ 1: t('checkin.intakeFarLess'), 5: t('checkin.intakeNormal'), 10: t('checkin.intakeFarMore') }} hint={t('checkin.intakeHint')} />
          </section>

          <section className="cyber-card quiet stack">
            <StepperField
              label={t('checkin.weight')}
              hint={lastWeight !== null ? t('checkin.weightHint', { last: fmtNum(lastWeight, lang, 1) }) : t('checkin.weightHintFirst')}
              unit={t('common.kg')}
              lang={lang}
              value={fields.weightKg}
              onChange={(v) => set('weightKg', v)}
              step={0.1}
              min={POLICY.checkin.hard.weightMin}
              max={POLICY.checkin.hard.weightMax}
              {...(lastWeight !== null ? { start: lastWeight } : {})}
            />
            <ScaleField label={t('checkin.stress')} lang={lang} value={fields.stress} onChange={(v) => set('stress', v)} anchors={{ 1: t('checkin.stressLow'), 10: t('checkin.stressHigh') }} />
          </section>

          {confirming && (
            <section className="cyber-card stack" role="alert">
              <h3>{t('checkin.unusual.title')}</h3>
              <ul>
                {unusual.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
              <div className="row">
                <button type="button" className="cyber-btn" onClick={() => void save(true)}>{t('checkin.unusual.saveAnyway')}</button>
                <button type="button" className="cyber-btn ghost" onClick={() => setConfirming(false)}>{t('checkin.unusual.review')}</button>
              </div>
            </section>
          )}

          <button type="button" className="cyber-btn" disabled={!dirty || loading || status === 'saving'} onClick={() => void save()}>
            {t('common.save')}
          </button>
        </>
      )}
    </div>
  );
}
