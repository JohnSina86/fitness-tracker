import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/app/components/NumberField';
import { Segmented } from '@/app/components/Segmented';
import { useDb } from '@/app/db';
import { useProfile, useProfileStore } from '@/app/profileStore';
import { restingHrRepo } from '@/db/repos/profile';
import type { Calendar, Language } from '@/domain/types';
import { fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';

export function SettingsScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const update = useProfileStore((s) => s.update);
  const lang = profile.language;

  const [restingHr, setRestingHr] = useState<number | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    void restingHrRepo.effectiveAt(db, clock.get().today()).then(setRestingHr);
  }, [db]);

  const flash = () => {
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 1500);
  };

  const patch = async (p: Parameters<typeof update>[1]) => {
    await update(db, p);
    flash();
  };

  const strengthPct = Math.round(profile.trainingScoreBias * 100);

  return (
    <div className="screen stack">
      <h1>{t('settings.title')}</h1>
      <div aria-live="polite" className="sr-only">{savedMsg ? t('settings.saved') : ''}</div>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.profile')}</h2>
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
          onChange={(reportCalendar) => {
            if (reportCalendar !== profile.reportCalendar && window.confirm(t('settings.calendarWarning'))) void patch({ reportCalendar });
          }}
          hint={t('settings.calendarWarning')}
          options={[
            { value: 'gregorian', label: t('onboarding.gregorian') },
            { value: 'jalali', label: t('onboarding.jalali') },
          ]}
        />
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
            if (v !== null && v >= 25 && v <= 150) void restingHrRepo.set(db, clock.get().today(), v).then(flash);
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
      </section>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.notifications')}</h2>
        <div className="row">
          <input id="notify" type="checkbox" checked={profile.notifyEnabled} onChange={(e) => void patch({ notifyEnabled: e.target.checked })} style={{ width: 24, height: 24 }} />
          <label htmlFor="notify">{t('settings.notifyEnabled')}</label>
        </div>
        <div className="field">
          <label htmlFor="notify-time">{t('settings.notifyTime')}</label>
          <input id="notify-time" className="cyber-input" type="time" dir="ltr" value={profile.notifyTime} onChange={(e) => e.target.value && void patch({ notifyTime: e.target.value })} />
          <span className="hint">{t('settings.notifyHint')}</span>
        </div>
      </section>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.display')}</h2>
        <div className="row">
          <input id="motion" type="checkbox" checked={profile.reducedMotion} onChange={(e) => void patch({ reducedMotion: e.target.checked })} style={{ width: 24, height: 24 }} />
          <label htmlFor="motion">{t('settings.reducedMotion')}</label>
        </div>
        <span className="hint">{t('settings.reducedMotionHint')}</span>
      </section>

      <section className="cyber-card quiet stack">
        <h2>{t('settings.about')}</h2>
        <p>{t('settings.aboutStorage')}</p>
      </section>
    </div>
  );
}
