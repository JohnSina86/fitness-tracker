import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { exerciseRepo, ExerciseError, type Exercise, type ExerciseInput } from '@/db/repos/exercise';
import { ExerciseForm } from '@/features/exercises/ExerciseForm';

interface Props {
  onPick: (exercise: Exercise) => void;
  onClose: () => void;
}

/** Search the library or create an exercise on the fly; either way it is appended to the library. */
export function ExercisePicker({ onPick, onClose }: Props) {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Exercise[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void exerciseRepo.search(db, query).then((r) => alive && setItems(r));
    return () => {
      alive = false;
    };
  }, [db, query]);

  const create = async (input: ExerciseInput) => {
    setError(null);
    try {
      onPick(await exerciseRepo.create(db, input));
    } catch (e) {
      setError(e instanceof ExerciseError ? e.code : String(e));
    }
  };

  const exact = items.some((i) => i.searchKey === query.trim().toLowerCase());

  return (
    <section className="cyber-card stack" role="dialog" aria-label={t('workout.addExercise')}>
      {creating ? (
        <ExerciseForm lang={profile.language} initialName={query} onSubmit={create} onCancel={() => setCreating(false)} error={error} />
      ) : (
        <>
          <input className="cyber-input" placeholder={t('exercise.search')} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus aria-label={t('exercise.search')} />
          <ul className="list">
            {items.map((ex) => (
              <li key={ex.id}>
                <button type="button" className="cyber-btn ghost wide" onClick={() => onPick(ex)}>
                  {ex.name} <small className="muted">· {t(`exercise.modes.${ex.trackingMode}`)}</small>
                </button>
              </li>
            ))}
          </ul>
          {items.length === 0 && !query && <p className="muted">{t('exercise.empty')}</p>}
          {!exact && (
            <button type="button" className="cyber-btn" onClick={() => setCreating(true)}>
              {query ? t('exercise.createNamed', { name: query }) : t('exercise.new')}
            </button>
          )}
          <button type="button" className="cyber-btn ghost" onClick={onClose}>{t('common.cancel')}</button>
        </>
      )}
    </section>
  );
}
