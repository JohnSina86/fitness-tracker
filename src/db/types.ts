export type SqlParam = string | number | null | Uint8Array;

/** The subset of a connection that works inside and outside a transaction. */
export interface DbExecutor {
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  query<T extends object = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  /** One or more statements with no parameters (DDL, pragmas). */
  execute(sql: string): Promise<void>;
}

export interface Db extends DbExecutor {
  /** Runs `fn` in one transaction; rolls back on throw. Nested calls join the outer transaction. */
  tx<T>(fn: (t: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface Migration {
  version: number;
  name: string;
  up(db: DbExecutor): Promise<void>;
}

export class DbError extends Error {
  constructor(
    message: string,
    public readonly code: 'foreign_keys_off' | 'migration_failed' | 'open_failed',
    public override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'DbError';
  }
}
