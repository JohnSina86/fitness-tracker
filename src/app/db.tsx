import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openCapacitorDb } from '@/db/capacitor';
import { prepareDb } from '@/db/open';
import { DbError, type Db } from '@/db/types';
import { reconcileSafetyCopy } from '@/platform/backup';
import { shareText, stamp, writePrivateText } from '@/platform/files';

const DbContext = createContext<Db | null>(null);

type State = { status: 'loading' } | { status: 'ready'; db: Db } | { status: 'error'; error: unknown; db: Db | null };

/** Durable copy of the raw data before any schema upgrade (skipped on a fresh install). */
async function safetyExport(db: Db, from: number, to: number): Promise<void> {
  if (from === 0) return;
  const raw = await db.exportRaw();
  await writePrivateText(`safety/pre-migration-v${from}-to-v${to}-${stamp()}.json`, raw);
}

export function DbProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const { t } = useTranslation();

  // Concurrent opens (StrictMode's double effect in dev, a retry tapped twice) share one attempt:
  // two connections migrating the same file at once would collide on the pending migrations.
  const opening = useRef<Promise<void> | null>(null);
  const open = useCallback(() => (opening.current ??= openOnce().finally(() => (opening.current = null))), []);
  const openOnce = async () => {
    setState({ status: 'loading' });
    let db: Db | null = null;
    try {
      db = await openCapacitorDb();
      await prepareDb(db, (from, to) => safetyExport(db!, from, to));
      // Finish an import interrupted between its commit and the promotion of its undo copy,
      // before any screen (writer) mounts. A file error here must not keep the app from opening.
      await reconcileSafetyCopy(db).catch((e: unknown) => console.error('safety copy reconcile failed', e));
      // Dev-only console access: `__db.query('SELECT …')`, `__seed(90)`.
      if (import.meta.env.DEV) {
        const w = window as unknown as { __db: Db; __seed: (days?: number) => Promise<string> };
        w.__db = db;
        const handle = db;
        w.__seed = async (days = 90) => (await import('@/dev/seed')).seed(handle, (await import('@/platform/clock')).clock.get().today(), days);
      }
      setState({ status: 'ready', db });
    } catch (error) {
      console.error(error);
      setState({ status: 'error', error, db });
    }
  };

  useEffect(() => {
    void open();
  }, [open]);

  if (state.status === 'loading') return <div className="screen"><p>{t('common.loading')}</p></div>;
  if (state.status === 'error') {
    const e = state.error;
    let message = t('db.openFailed');
    if (e instanceof DbError) {
      if (e.code === 'foreign_keys_off') message = t('db.foreignKeysOff');
      if (e.code === 'migration_failed') {
        const { from = 0, failedVersion = 0, appliedThrough = 0 } = e.info;
        message = appliedThrough > from ? t('db.migrationFailedPartial', { from, applied: appliedThrough, failed: failedVersion }) : t('db.migrationFailed', { failed: failedVersion });
      }
    }
    const exportRaw = async () => {
      if (!state.db) return;
      await shareText(`fitness-tracker-raw-${stamp()}.json`, await state.db.exportRaw(), t('db.exportRaw'));
    };
    return (
      <div className="screen stack" role="alert">
        <h1>{t('app.name')}</h1>
        <p>{message}</p>
        <pre className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem' }}>{String(e instanceof Error ? (e.cause ?? e.message) : e)}</pre>
        <div className="row">
          <button className="cyber-btn" onClick={() => void open()}>{t('db.retry')}</button>
          {state.db && <button className="cyber-btn ghost" onClick={() => void exportRaw()}>{t('db.exportRaw')}</button>}
        </div>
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
