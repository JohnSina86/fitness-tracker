import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { DbError, type Db, type DbExecutor, type SqlParam } from './types';

export const DB_NAME = 'fittrack';

/**
 * Production adapter over @capacitor-community/sqlite.
 * Every statement is sent with `transaction = false`; transactions are managed
 * explicitly here so multi-statement writes are atomic. On web (jeep-sqlite),
 * the store is persisted to IndexedDB after each write.
 */
class CapacitorExecutor implements DbExecutor {
  constructor(
    protected readonly conn: SQLiteDBConnection,
    protected readonly afterWrite: () => Promise<void>,
  ) {}

  async run(sql: string, params: SqlParam[] = []) {
    const res = await this.conn.run(sql, params as unknown[], false);
    await this.afterWrite();
    return { changes: res.changes?.changes ?? 0 };
  }

  async query<T extends object = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const res = await this.conn.query(sql, params as unknown[]);
    return (res.values ?? []) as T[];
  }

  async execute(sql: string) {
    await this.conn.execute(sql, false);
    await this.afterWrite();
  }
}

class CapacitorDb extends CapacitorExecutor implements Db {
  private depth = 0;

  constructor(
    conn: SQLiteDBConnection,
    private readonly sqlite: SQLiteConnection,
    private readonly isWeb: boolean,
  ) {
    super(conn, async () => {
      if (this.isWeb && this.depth === 0) await this.sqlite.saveToStore(DB_NAME);
    });
  }

  async tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T> {
    if (this.depth > 0) {
      this.depth += 1;
      try {
        return await fn(this);
      } finally {
        this.depth -= 1;
      }
    }
    this.depth = 1;
    await this.conn.beginTransaction();
    try {
      const out = await fn(this);
      await this.conn.commitTransaction();
      this.depth = 0;
      if (this.isWeb) await this.sqlite.saveToStore(DB_NAME);
      return out;
    } catch (e) {
      this.depth = 0;
      try {
        await this.conn.rollbackTransaction();
      } catch {
        /* already rolled back */
      }
      throw e;
    }
  }

  async close() {
    await this.conn.close();
    await this.sqlite.closeConnection(DB_NAME, false);
  }
}

let webReady: Promise<void> | null = null;

async function ensureWebStore(sqlite: SQLiteConnection): Promise<void> {
  webReady ??= (async () => {
    const { defineCustomElements } = await import('jeep-sqlite/loader');
    defineCustomElements(window);
    if (!document.querySelector('jeep-sqlite')) {
      document.body.appendChild(document.createElement('jeep-sqlite'));
    }
    await customElements.whenDefined('jeep-sqlite');
    await sqlite.initWebStore();
  })();
  await webReady;
}

export async function openCapacitorDb(): Promise<Db> {
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  const isWeb = Capacitor.getPlatform() === 'web';
  try {
    if (isWeb) await ensureWebStore(sqlite);

    const consistent = (await sqlite.checkConnectionsConsistency()).result ?? false;
    const exists = (await sqlite.isConnection(DB_NAME, false)).result ?? false;
    const conn =
      consistent && exists
        ? await sqlite.retrieveConnection(DB_NAME, false)
        : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);

    await conn.open();
    await conn.execute('PRAGMA foreign_keys = ON;', false);
    return new CapacitorDb(conn, sqlite, isWeb);
  } catch (cause) {
    throw new DbError('Could not open the database', 'open_failed', cause);
  }
}
