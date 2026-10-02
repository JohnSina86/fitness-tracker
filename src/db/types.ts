export type SqlParam = string | number | null | Uint8Array;

/**
 * A database handle. Outside a transaction every call is serialized on the
 * connection. Inside `tx`, the callback receives an executor that is bound to
 * that transaction; calling `tx` on it again joins the same transaction.
 *
 * Footgun: inside a `tx` callback, only use the executor you were given.
 * Calling the outer `Db` from inside a transaction waits for the connection
 * lock that the transaction holds, and deadlocks.
 */
export interface DbExecutor {
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  query<T extends object = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  /** One or more statements with no parameters (DDL, pragmas). */
  execute(sql: string): Promise<void>;
  /** Runs `fn` atomically; rolls back on throw. Joins an enclosing transaction. */
  tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T>;
}

export interface Db extends DbExecutor {
  close(): Promise<void>;
  /** Schema-agnostic dump of every table (for pre-migration safety copies and recovery). */
  exportRaw(): Promise<string>;
}

export interface Migration {
  version: number;
  name: string;
  up(db: DbExecutor): Promise<void>;
}

export type DbErrorCode = 'foreign_keys_off' | 'migration_failed' | 'open_failed';

export class DbError extends Error {
  constructor(
    message: string,
    public readonly code: DbErrorCode,
    public override readonly cause?: unknown,
    /** For migration_failed: versions involved, so the UI can say what was applied. */
    public readonly info: { from?: number; to?: number; failedVersion?: number; appliedThrough?: number } = {},
  ) {
    super(message);
    this.name = 'DbError';
  }
}
