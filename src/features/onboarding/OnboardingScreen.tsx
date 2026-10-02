import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { NumberField } from '@/app/components/NumberField';
import { Segmented } from '@/app/components/Segmented';
import { useDb } from '@/app/db';
import { useProfileStore } from '@/app/profileStore';
import { profileRepo, restingHrRepo } from '@/db/repos/profile';
import { seriesRepo } from '@/db/repos/series';
import { isLocalDate } from '@/domain/calendar';
import { ageAt } from '@/domain/trimp';
import type { Calendar, Language, Sex } from '@/domain/types';
import { applyLanguage } from '@/i18n';
import { clock } from '@/platform/clock';

export function OnboardingScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const navigate = useNavigate();
  const setProfile = useProfileStore((s) => s.set);

  const [language, setLanguage] = useState<Language>('en');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [heightCm, setHeightCm] = useState<number | null>(null);
  const [sex, setSex] = useState<Sex>('M');
  const [calendar, setCalendar] = useState<Calendar>('gregorian');
  const [calendarTouched, setCalendarTouched] = useState(false);
  const [restingHr, setRestingHr] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  const today = clock.get().today();
  const errors = {
    name: name.trim().length === 0,
    dob: !isLocalDate(dob) || ageAt(dob, today) < 10 || ageAt(dob, today) > 100,
    height: heightCm === null || heightCm < 100 || heightCm > 250,
    restingHr: restingHr !== null && (restingHr < 25 || restingHr > 150),
  };
  const hasErrors = Object.values(errors).some(Boolean);

  const chooseLanguage = (l: Language) => {
    setLanguage(l);
    applyLanguage(l);
    if (!calendarTouched) setCalendar(l === 'fa' ? 'jalali' : 'gregorian');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (hasErrors || saving) return;
    setSaving(true);
    try {
      const profile = await db.tx(async (tx) => {
        const p = await profileRepo.create(tx, {
          name,
          dob,
          heightCm: heightCm!,
          sex,
          language,
          reportCalendar: calendar,
          createdLocalDate: today,
        });
        if (restingHr !== null) await restingHrRepo.set(tx, today, restingHr);
        await seriesRepo.start(tx, calendar, today);
        return p;
      });
      setProfile(profile);
      navigate('/', { replace: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="screen stack" onSubmit={submit} noValidate>
      <h1>{t('onboarding.title')}</h1>
      <p>{t('onboarding.intro')}</p>

      <Segmented
        label={t('onboarding.language')}
        value={language}
        onChange={chooseLanguage}
        options={[
          { value: 'en', label: 'English' },
          { value: 'fa', label: 'فارسی' },
        ]}
      />

      <div className="field">
        <label htmlFor="ob-name">{t('onboarding.name')}</label>
        <input id="ob-name" className="cyber-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" required />
        {submitted && errors.name && <span className="error">{t('onboarding.errors.name')}</span>}
      </div>

      <div className="field">
        <label htmlFor="ob-dob">{t('onboarding.dob')}</label>
        <input id="ob-dob" className="cyber-input" type="date" dir="ltr" value={dob} onChange={(e) => setDob(e.target.value)} required />
        {submitted && errors.dob ? <span className="error">{t('onboarding.errors.dob')}</span> : <span className="hint">{t('onboarding.dobHint')}</span>}
      </div>

      <NumberField
        label={t('onboarding.height')}
        unit={t('common.cm')}
        lang={language}
        value={heightCm}
        onChange={setHeightCm}
        step={1}
        decimals={0}
        error={submitted && errors.height ? t('onboarding.errors.height') : undefined}
        required
      />

      <Segmented
        label={t('onboarding.sex')}
        value={sex}
        onChange={setSex}
        hint={t('onboarding.sexHint')}
        options={[
          { value: 'M', label: t('onboarding.male') },
          { value: 'F', label: t('onboarding.female') },
        ]}
      />

      <Segmented
        label={t('onboarding.calendar')}
        value={calendar}
        onChange={(c) => {
          setCalendar(c);
          setCalendarTouched(true);
        }}
        hint={t('onboarding.calendarHint')}
        options={[
          { value: 'gregorian', label: t('onboarding.gregorian') },
          { value: 'jalali', label: t('onboarding.jalali') },
        ]}
      />

      <NumberField
        label={<>{t('onboarding.restingHr')} <span className="muted">({t('common.optional')})</span></>}
        unit={t('common.bpm')}
        lang={language}
        value={restingHr}
        onChange={setRestingHr}
        step={1}
        decimals={0}
        hint={t('onboarding.restingHrHint')}
        error={submitted && errors.restingHr ? t('onboarding.errors.restingHr') : undefined}
      />

      <button className="cyber-btn" type="submit" disabled={saving}>
        {t('onboarding.finish')}
      </button>
    </form>
  );
}
