import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { Mutex } from './mutex';
import type { Db, DbExecutor, SqlParam } from './types';

/**
 * In-memory SQLite via sql.js. Used by unit tests (real SQLite engine in Node)
 * and as a dev fallback. Not used on the device.
 */
class Raw {
  constructor(readonly db: Database) {}

  run(sql: string, params: SqlParam[] = []) {
    this.db.run(sql, params as SqlValue[]);
    return { changes: this.db.getRowsModified() };
  }

  query<T extends object>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as SqlValue[]);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  execute(sql: string) {
    this.db.exec(sql);
  }
}

/** Executor handed to a `tx` callback: direct access, no locking, nested tx joins. */
class TxExecutor implements DbExecutor {
  constructor(private readonly raw: Raw) {}
  async run(sql: string, params?: SqlParam[]) {
    return this.raw.run(sql, params);
  }
  async query<T extends object = Record<string, unknown>>(sql: string, params?: SqlParam[]) {
    return this.raw.query<T>(sql, params);
  }
  async execute(sql: string) {
    this.raw.execute(sql);
  }
  tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

class SqlJsDb implements Db {
  private readonly mutex = new Mutex();
  private readonly raw: Raw;

  constructor(db: Database) {
    this.raw = new Raw(db);
  }

  run(sql: string, params?: SqlParam[]) {
    return this.mutex.run(async () => this.raw.run(sql, params));
  }

  query<T extends object = Record<string, unknown>>(sql: string, params?: SqlParam[]) {
    return this.mutex.run(async () => this.raw.query<T>(sql, params));
  }

  execute(sql: string) {
    return this.mutex.run(async () => this.raw.execute(sql));
  }

  tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T> {
    return this.mutex.run(async () => {
      this.raw.execute('BEGIN');
      try {
        const out = await fn(new TxExecutor(this.raw));
        this.raw.execute('COMMIT');
        return out;
      } catch (e) {
        this.raw.execute('ROLLBACK');
        throw e;
      }
    });
  }

  async close() {
    this.raw.db.close();
  }

  exportRaw(): Promise<string> {
    return this.mutex.run(async () => {
      const tables = this.raw.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
      const out: Record<string, unknown[]> = {};
      for (const t of tables) out[t.name] = this.raw.query(`SELECT * FROM "${t.name}"`);
      const ver = this.raw.query<{ user_version: number }>('PRAGMA user_version')[0]?.user_version ?? 0;
      return JSON.stringify({ kind: 'raw-dump', userVersion: ver, exportedAt: new Date().toISOString(), tables: out });
    });
  }

  /** Raw bytes of the database file (for tests). */
  export(): Uint8Array {
    return this.raw.db.export();
  }
}

export async function openSqlJsDb(bytes?: Uint8Array): Promise<SqlJsDb> {
  const SQL = await initSqlJs();
  const raw = bytes ? new SQL.Database(bytes) : new SQL.Database();
  raw.exec('PRAGMA foreign_keys = ON');
  return new SqlJsDb(raw);
}

export type { SqlJsDb };
