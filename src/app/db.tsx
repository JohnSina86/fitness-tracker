import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openCapacitorDb } from '@/db/capacitor';
import { prepareDb } from '@/db/open';
import { DbError, type Db } from '@/db/types';

const DbContext = createContext<Db | null>(null);

type State = { status: 'loading' } | { status: 'ready'; db: Db } | { status: 'error'; error: unknown };

export function DbProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const { t } = useTranslation();

  const open = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const db = await prepareDb(await openCapacitorDb());
      setState({ status: 'ready', db });
    } catch (error) {
      console.error(error);
      setState({ status: 'error', error });
    }
  }, []);

  useEffect(() => {
    void open();
  }, [open]);

  if (state.status === 'loading') return <div className="screen"><p>{t('common.loading')}</p></div>;
  if (state.status === 'error') {
    const e = state.error;
    const key = e instanceof DbError ? ({ open_failed: 'db.openFailed', migration_failed: 'db.migrationFailed', foreign_keys_off: 'db.foreignKeysOff' } as const)[e.code] : 'db.openFailed';
    return (
      <div className="screen stack" role="alert">
        <h1>{t('app.name')}</h1>
        <p>{t(key)}</p>
        <pre className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem' }}>{String(e instanceof Error ? (e.cause ?? e.message) : e)}</pre>
        <button className="cyber-btn" onClick={() => void open()}>{t('db.retry')}</button>
      </div>
    );
  }
  return <DbContext.Provider value={state.db}>{children}</DbContext.Provider>;
}

export function useDb(): Db {
  const db = useContext(DbContext);
  if (!db) throw new Error('useDb outside DbProvider');
  return db;
}
