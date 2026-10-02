import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { checkinRepo, CHECKIN_FIELDS, isCheckinComplete, type Checkin } from '@/db/repos/checkin';
import { fmtNum } from '@/i18n/format';
import { clock } from '@/platform/clock';

export function HomeScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const [today, setToday] = useState<Checkin | null>(null);

  useEffect(() => {
    void checkinRepo.get(db, clock.get().today()).then(setToday);
  }, [db]);

  const filled = today ? CHECKIN_FIELDS.filter((k) => today[k] !== null).length : 0;

  return (
    <div className="screen stack">
      <h1>{t('home.greeting', { name: profile.name })}</h1>
      <div className="cyber-card">
        <p>{t('home.placeholder')}</p>
      </div>
      <div className="cyber-card quiet stack">
        <p>{isCheckinComplete(today) ? t('home.checkinDone') : t('home.checkinTodo', { n: fmtNum(filled, profile.language), total: fmtNum(CHECKIN_FIELDS.length, profile.language) })}</p>
        <Link className="cyber-btn ghost" to="/checkin">{t('home.goCheckin')}</Link>
      </div>
    </div>
  );
}
