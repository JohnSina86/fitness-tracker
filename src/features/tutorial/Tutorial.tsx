import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDb } from '@/app/db';
import { useProfileStore } from '@/app/profileStore';
import { fmtNum } from '@/i18n/format';

const STEPS = ['checkin', 'workouts', 'suggestions', 'report', 'body'] as const;

/**
 * First-run walkthrough: five cards, Next/Back/Skip. Marks `tutorial_seen`
 * when finished or skipped; replayable from Settings.
 */
export function Tutorial({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const db = useDb();
  const update = useProfileStore((s) => s.update);
  const profile = useProfileStore((s) => s.profile);
  const [i, setI] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const lang = profile?.language ?? 'en';

  useEffect(() => {
    heading.current?.focus();
  }, [i]);

  const finish = async () => {
    if (profile && !profile.tutorialSeen) await update(db, { tutorialSeen: true });
    onDone();
  };

  const step = STEPS[i]!;
  const last = i === STEPS.length - 1;

  return (
    <div className="tutorial" role="dialog" aria-modal="true" aria-labelledby="tut-title">
      <div className="cyber-card stack tutorial-card">
        <p className="hint">{t('tutorial.progress', { n: fmtNum(i + 1, lang), total: fmtNum(STEPS.length, lang) })}</p>
        <h2 id="tut-title" ref={heading} tabIndex={-1}>{t(`help.topics.${step}.title`)}</h2>
        {(t(`tutorial.steps.${step}`, { returnObjects: true }) as string[]).map((p, k) => <p key={k}>{p}</p>)}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="cyber-btn ghost" onClick={() => void finish()}>{t('tutorial.skip')}</button>
          <div className="row">
            {i > 0 && <button type="button" className="cyber-btn ghost" onClick={() => setI(i - 1)}>{t('common.back')}</button>}
            {last ? (
              <button type="button" className="cyber-btn" onClick={() => void finish()}>{t('tutorial.finish')}</button>
            ) : (
              <button type="button" className="cyber-btn" onClick={() => setI(i + 1)}>{t('common.continue')}</button>
            )}
          </div>
        </div>
        <p className="hint">
          <Link to="/help" onClick={() => void finish()}>{t('tutorial.moreInHelp')}</Link>
        </p>
      </div>
    </div>
  );
}
