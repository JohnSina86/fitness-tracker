import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type { Db, DbExecutor, SqlParam } from './types';

/**
 * In-memory SQLite via sql.js. Used by unit tests (real SQLite engine in Node)
 * and as a dev fallback. Not used on the device.
 */
class SqlJsExecutor implements DbExecutor {
  constructor(protected readonly db: Database) {}

  async run(sql: string, params: SqlParam[] = []) {
    this.db.run(sql, params as SqlValue[]);
    return { changes: this.db.getRowsModified() };
  }

  async query<T extends object = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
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

  async execute(sql: string) {
    this.db.exec(sql);
  }
}

class SqlJsDb extends SqlJsExecutor implements Db {
  private depth = 0;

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
    this.db.exec('BEGIN');
    try {
      const out = await fn(this);
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.depth = 0;
    }
  }

  async close() {
    this.db.close();
  }

  /** Raw bytes of the database file (for tests and exports). */
  export(): Uint8Array {
    return this.db.export();
  }
}

export async function openSqlJsDb(bytes?: Uint8Array): Promise<SqlJsDb> {
  const SQL = await initSqlJs();
  const raw = bytes ? new SQL.Database(bytes) : new SQL.Database();
  raw.exec('PRAGMA foreign_keys = ON');
  return new SqlJsDb(raw);
}

export type { SqlJsDb };
