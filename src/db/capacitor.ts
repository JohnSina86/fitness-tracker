import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Mutex } from './mutex';
import { DbError, type Db, type DbExecutor, type SqlParam } from './types';

export const DB_NAME = 'fittrack';

/**
 * Production adapter over @capacitor-community/sqlite.
 * Every statement is sent with `transaction = false`; transactions are managed
 * explicitly, and all top-level operations are serialized on the connection so
 * nothing can interleave with an open transaction. On web (jeep-sqlite) the
 * store is persisted to IndexedDB after each top-level write.
 */
class Raw {
  constructor(readonly conn: SQLiteDBConnection) {}

  async run(sql: string, params: SqlParam[] = []) {
    const res = await this.conn.run(sql, params as unknown[], false);
    return { changes: res.changes?.changes ?? 0 };
  }

  async query<T extends object>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const res = await this.conn.query(sql, params as unknown[]);
    return (res.values ?? []) as T[];
  }

  async execute(sql: string) {
    await this.conn.execute(sql, false);
  }
}

class TxExecutor implements DbExecutor {
  constructor(private readonly raw: Raw) {}
  run(sql: string, params?: SqlParam[]) {
    return this.raw.run(sql, params);
  }
  query<T extends object = Record<string, unknown>>(sql: string, params?: SqlParam[]) {
    return this.raw.query<T>(sql, params);
  }
  execute(sql: string) {
    return this.raw.execute(sql);
  }
  tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

class CapacitorDb implements Db {
  private readonly mutex = new Mutex();
  private readonly raw: Raw;

  constructor(
    conn: SQLiteDBConnection,
    private readonly sqlite: SQLiteConnection,
    private readonly isWeb: boolean,
  ) {
    this.raw = new Raw(conn);
  }

  private async persist() {
    if (this.isWeb) await this.sqlite.saveToStore(DB_NAME);
  }

  run(sql: string, params?: SqlParam[]) {
    return this.mutex.run(async () => {
      const r = await this.raw.run(sql, params);
      await this.persist();
      return r;
    });
  }

  query<T extends object = Record<string, unknown>>(sql: string, params?: SqlParam[]) {
    return this.mutex.run(() => this.raw.query<T>(sql, params));
  }

  execute(sql: string) {
    return this.mutex.run(async () => {
      await this.raw.execute(sql);
      await this.persist();
    });
  }

  tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T> {
    return this.mutex.run(async () => {
      await this.raw.conn.beginTransaction();
      try {
        const out = await fn(new TxExecutor(this.raw));
        await this.raw.conn.commitTransaction();
        await this.persist();
        return out;
      } catch (e) {
        try {
          await this.raw.conn.rollbackTransaction();
        } catch {
          /* already rolled back */
        }
        throw e;
      }
    });
  }

  async close() {
    await this.mutex.run(async () => {
      await this.raw.conn.close();
      await this.sqlite.closeConnection(DB_NAME, false);
    });
  }

  exportRaw(): Promise<string> {
    return this.mutex.run(async () => {
      // The plugin's export carries the connection's constructor version, not the schema version.
      const ver = (await this.raw.query<{ user_version: number }>('PRAGMA user_version'))[0]?.user_version ?? 0;
      const res = await this.raw.conn.exportToJson('full');
      return JSON.stringify({ kind: 'raw-dump', userVersion: Number(ver), exportedAt: new Date().toISOString(), plugin: res.export });
    });
  }
}

let webReady: Promise<void> | null = null;

async function ensureWebStore(sqlite: SQLiteConnection): Promise<void> {
  webReady ??= (async () => {
    const { defineCustomElements } = await import('jeep-sqlite/loader');
    defineCustomElements(window);
    if (!document.querySelector('jeep-sqlite')) {
      const el = document.createElement('jeep-sqlite') as HTMLElement & { wasmPath?: string };
      // The wasm file ships in public/assets; resolve it from the build's base so the app also runs from a subfolder
      // (the engine's own default is the site root, "/assets").
      el.wasmPath = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/assets`;
      document.body.appendChild(el);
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
