import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDb } from '@/app/db';
import { useProfile } from '@/app/profileStore';
import { exerciseRepo, ExerciseError, type Exercise, type ExerciseInput } from '@/db/repos/exercise';
import { ExerciseForm } from './ExerciseForm';

/** The user's own exercise list: search, create, edit, archive. Starts empty by design. */
export function ExerciseLibraryScreen() {
  const { t } = useTranslation();
  const db = useDb();
  const profile = useProfile();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Exercise[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Exercise | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setItems(await exerciseRepo.search(db, query, { includeArchived: showArchived }));
  }, [db, query, showArchived]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = async (input: ExerciseInput) => {
    setError(null);
    try {
      if (editing === 'new') await exerciseRepo.create(db, input);
      else if (editing) await exerciseRepo.update(db, editing.id, input);
      setEditing(null);
      await refresh();
    } catch (e) {
      setError(e instanceof ExerciseError ? e.code : String(e));
    }
  };

  const archive = async (ex: Exercise) => {
    if (!(await exerciseRepo.deleteUnused(db, ex.id))) await exerciseRepo.setArchived(db, ex.id, !ex.archived);
    await refresh();
  };

  return (
    <div className="screen stack">
      <h1>{t('exercise.libraryTitle')}</h1>

      {editing ? (
        <section className="cyber-card quiet stack">
          <h2>{editing === 'new' ? t('exercise.newTitle') : t('exercise.editTitle')}</h2>
          <ExerciseForm lang={profile.language} initial={editing === 'new' ? null : editing} initialName={query} onSubmit={save} onCancel={() => { setEditing(null); setError(null); }} error={error} />
        </section>
      ) : (
        <>
          <div className="row">
            <input className="cyber-input" placeholder={t('exercise.search')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('exercise.search')} />
            <button type="button" className="cyber-btn" onClick={() => setEditing('new')}>{t('exercise.new')}</button>
          </div>
          <div className="row check-row">
            <input id="ex-archived" type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            <label htmlFor="ex-archived" style={{ textTransform: 'none', letterSpacing: 0 }}>{t('exercise.showArchived')}</label>
          </div>
          {items.length === 0 && <p className="muted">{query ? t('exercise.noMatch') : t('exercise.empty')}</p>}
          <ul className="list">
            {items.map((ex) => (
              <li key={ex.id} className="cyber-card quiet">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <strong style={{ color: 'var(--ui-text)' }}>{ex.name}</strong>
                    <div className="hint">
                      {t(`exercise.modes.${ex.trackingMode}`)}
                      {ex.benchmark && <> · {t(`exercise.benchmarks.${ex.benchmark}`)}</>}
                      {ex.muscles.filter((m) => m.role === 'primary').map((m) => <> · {t(`muscles.${m.muscle}`)}</>)}
                      {ex.archived && <> · {t('exercise.archived')}</>}
                    </div>
                  </div>
                  <div className="row">
                    <button type="button" className="cyber-btn ghost" onClick={() => setEditing(ex)}>{t('exercise.edit')}</button>
                    <button type="button" className="cyber-btn ghost" onClick={() => void archive(ex)}>{ex.archived ? t('exercise.unarchive') : t('exercise.archive')}</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
