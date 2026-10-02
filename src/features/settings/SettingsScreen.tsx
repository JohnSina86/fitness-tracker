import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { NumberField } from '@/app/components/NumberField';
import { Segmented } from '@/app/components/Segmented';
import { useDb } from '@/app/db';
import { useProfile, useProfileStore } from '@/app/profileStore';
import { ProfileError, profileRepo, restingHrRepo } from '@/db/repos/profile';
import { seriesRepo, SeriesError } from '@/db/repos/series';
import { ageAt } from '@/domain/trimp';
import type { Calendar, Language, Sex } from '@/domain/types';
import { fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';
import { permissionState, type PermissionState } from '@/platform/notifications';
import { recomputeAllUnderCurrentRules } from '@/features/report/reportService';
import { BackupSection } from './BackupSection';

export function SettingsScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const update = useProfileStore((s) => s.update);
  const setProfile = useProfileStore((s) => s.set);
  const lang = profile.language;

  const [restingHr, setRestingHr] = useState<number | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  const [perm, setPerm] = useState<PermissionState>('unavailable');
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [recomputing, setRecomputing] = useState(false);

  // Reloaded after an import/restore too (the database object is the same, its contents are not).
  const [dataVersion, setDataVersion] = useState(0);
  useEffect(() => {
    void restingHrRepo.effectiveAt(db, clock.get().today()).then(setRestingHr);
  }, [db, dataVersion]);

  // Notification permission can change in Android settings; refresh when the app returns.
  useEffect(() => {
    const refresh = () => void permissionState().then(setPerm);
    refresh();
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const flash = () => {
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 1500);
  };

  const patch = async (p: Parameters<typeof update>[1]) => {
    await update(db, p);
    flash();
  };

  // Identity fields promised as editable at onboarding. Each saves on its own once valid;
  // an invalid value is shown with the onboarding message and never written.
  const [name, setName] = useState(profile.name);
  const [dob, setDob] = useState(profile.dob);
  const [heightCm, setHeightCm] = useState<number | null>(profile.heightCm);
  const [identityError, setIdentityError] = useState<'name' | 'dob' | 'height' | null>(null);
  // After an import/restore the store holds another profile: the editors follow it, except a field
  // being edited right now (its own blur/change then saves what the user typed, deliberately).
  useEffect(() => {
    const focused = document.activeElement?.id;
    if (focused !== 'st-name') setName(profile.name);
    if (focused !== 'st-dob') setDob(profile.dob);
    if (focused !== 'st-height') setHeightCm(profile.heightCm);
    setIdentityError(null);
  }, [profile.name, profile.dob, profile.heightCm]);
  const today = clock.get().today();
  const saveIdentity = async (p: Parameters<typeof update>[1], field: 'name' | 'dob' | 'height') => {
    try {
      await patch(p);
      setIdentityError(null);
    } catch (e) {
      setIdentityError(e instanceof ProfileError ? field : null);
      if (!(e instanceof ProfileError)) throw e;
    }
  };
  const saveName = () => {
    const v = name.trim();
    if (!v) return setIdentityError('name');
    setIdentityError(null);
    if (v !== profile.name) void saveIdentity({ name: v }, 'name');
  };
  const saveDob = (v: string) => {
    setDob(v);
    const age = /^\d{4}-\d{2}-\d{2}$/.test(v) ? ageAt(v, today) : NaN;
    if (!(age >= 10 && age <= 100)) return setIdentityError('dob');
    setIdentityError(null);
    if (v !== profile.dob) void saveIdentity({ dob: v }, 'dob');
  };
  const saveHeight = (v: number | null) => {
    setHeightCm(v);
    if (v === null || !Number.isInteger(v) || v < 100 || v > 250) return setIdentityError('height');
    setIdentityError(null);
    if (v !== profile.heightCm) void saveIdentity({ heightCm: v }, 'height');
  };

  const switchCalendar = async (reportCalendar: Calendar) => {
    if (reportCalendar === profile.reportCalendar) return;
    if (!window.confirm(t('settings.calendarWarning'))) return;
    try {
      const p = await db.tx(async (tx) => {
        await seriesRepo.switchCalendar(tx, reportCalendar, clock.get().today());
        return profileRepo.update(tx, { reportCalendar });
      });
      setProfile(p);
      setCalendarError(null);
      flash();
    } catch (e) {
      setCalendarError(e instanceof SeriesError ? t(e.code === 'same_day_with_reports' ? 'settings.calendarSameDay' : 'settings.calendarBackdated') : String(e));
    }
  };

  const strengthPct = Math.round(profile.trainingScoreBias * 100);

  return (
    <div className="screen stack">
      <h1>{t('settings.title')}</h1>
      <div aria-live="polite" className="sr-only">{savedMsg ? t('settings.saved') : ''}</div>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.profile')}</h2>
        <div className="field">
          <label htmlFor="st-name">{t('onboarding.name')}</label>
          <input id="st-name" className="cyber-input" value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} autoComplete="given-name" />
          {identityError === 'name' && <span className="error" role="alert">{t('onboarding.errors.name')}</span>}
        </div>
        <div className="field">
          <label htmlFor="st-dob">{t('onboarding.dob')}</label>
          <input id="st-dob" className="cyber-input" type="date" dir="ltr" value={dob} onChange={(e) => saveDob(e.target.value)} />
          {identityError === 'dob' ? <span className="error" role="alert">{t('onboarding.errors.dob')}</span> : <span className="hint">{t('onboarding.dobHint')}</span>}
        </div>
        <NumberField id="st-height" label={t('onboarding.height')} unit={t('common.cm')} lang={lang} value={heightCm} onChange={saveHeight} step={1} decimals={0} error={identityError === 'height' ? t('onboarding.errors.height') : undefined} />
        <Segmented<Sex>
          label={t('onboarding.sex')}
          value={profile.sex}
          onChange={(sex) => void patch({ sex })}
          hint={t('onboarding.sexHint')}
          options={[
            { value: 'M', label: t('onboarding.male') },
            { value: 'F', label: t('onboarding.female') },
          ]}
        />
        <p className="hint">{t('settings.rulesNote')}</p>
        <Segmented<Language>
          label={t('onboarding.language')}
          value={profile.language}
          onChange={(language) => void patch({ language })}
          options={[
            { value: 'en', label: 'English' },
            { value: 'fa', label: 'فارسی' },
          ]}
        />
        <Segmented<Calendar>
          label={t('onboarding.calendar')}
          value={profile.reportCalendar}
          onChange={(c) => void switchCalendar(c)}
          hint={t('settings.calendarWarning')}
          options={[
            { value: 'gregorian', label: t('onboarding.gregorian') },
            { value: 'jalali', label: t('onboarding.jalali') },
          ]}
        />
        {calendarError && <p className="error" role="alert">{calendarError}</p>}
        <NumberField
          label={t('settings.restingHrUpdate')}
          unit={t('common.bpm')}
          lang={lang}
          value={restingHr}
          step={1}
          decimals={0}
          hint={t('onboarding.restingHrHint')}
          onChange={(v) => {
            setRestingHr(v);
            // Only a whole number inside the stored range is written (the field rounds on blur, but the app may close before that).
            if (v !== null && Number.isInteger(v) && v >= 25 && v <= 150) void restingHrRepo.set(db, clock.get().today(), v).then(flash);
          }}
        />
      </section>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.scoring')}</h2>
        <div className="field">
          <label htmlFor="bias">{t('settings.bias')}</label>
          <input
            id="bias"
            type="range"
            min={0}
            max={1}
            step={0.1}
            dir="ltr"
            value={profile.trainingScoreBias}
            onChange={(e) => void patch({ trainingScoreBias: Number(e.target.value) })}
          />
          <span className="hint">{t('settings.biasHint', { strength: fmtNum(strengthPct, lang), cardio: fmtNum(100 - strengthPct, lang) })}</span>
        </div>
        <NumberField
          label={t('settings.cardioTarget')}
          lang={lang}
          value={profile.cardioTargetWeekly}
          step={10}
          min={50}
          max={2000}
          decimals={0}
          hint={t('settings.cardioTargetHint')}
          onChange={(v) => {
            if (v !== null && v > 0) void patch({ cardioTargetWeekly: v });
          }}
        />
        <p className="hint">{t('settings.rulesNote')}</p>
        <button
          type="button"
          className="cyber-btn ghost"
          disabled={recomputing}
          onClick={() => {
            if (!window.confirm(t('settings.recomputeConfirm'))) return;
            setRecomputing(true);
            void recomputeAllUnderCurrentRules(db, clock.get().today()).then(() => { setRecomputing(false); flash(); });
          }}
        >
          {t('settings.recomputeAll')}
        </button>
      </section>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.notifications')}</h2>
        <div className="row check-row">
          <input id="notify" type="checkbox" checked={profile.notifyEnabled} onChange={(e) => void patch({ notifyEnabled: e.target.checked })} />
          <label htmlFor="notify">{t('settings.notifyEnabled')}</label>
        </div>
        {profile.notifyEnabled && perm === 'denied' && (
          <p className="error" role="alert">{t('notify.denied')}</p>
        )}
        <div className="field">
          <label htmlFor="notify-time">{t('settings.notifyTime')}</label>
          <input id="notify-time" className="cyber-input" type="time" dir="ltr" value={profile.notifyTime} onChange={(e) => e.target.value && void patch({ notifyTime: e.target.value })} />
          <span className="hint">{t('settings.notifyHint')}</span>
        </div>
      </section>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.display')}</h2>
        <div className="row check-row">
          <input id="motion" type="checkbox" checked={profile.reducedMotion} onChange={(e) => void patch({ reducedMotion: e.target.checked })} />
          <label htmlFor="motion">{t('settings.reducedMotion')}</label>
        </div>
        <span className="hint">{t('settings.reducedMotionHint')}</span>
      </section>

      <BackupSection onReplaced={() => setDataVersion((n) => n + 1)} />

      <section className="cyber-card quiet stack">
        <h2>{t('settings.about')}</h2>
        <p>{t('settings.aboutStorage')}</p>
        <div className="row">
          <Link className="cyber-btn ghost" to="/help">{t('help.title')}</Link>
          <button type="button" className="cyber-btn ghost" onClick={() => window.dispatchEvent(new Event('ft:replay-tutorial'))}>{t('settings.replayTutorial')}</button>
        </div>
      </section>
    </div>
  );
}
