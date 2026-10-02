import { DbError, type Db, type Migration } from './types';

export async function userVersion(db: Db): Promise<number> {
  const rows = await db.query<{ user_version: number }>('PRAGMA user_version');
  return Number(rows[0]?.user_version ?? 0);
}

export async function assertForeignKeys(db: Db): Promise<void> {
  const rows = await db.query<{ foreign_keys: number }>('PRAGMA foreign_keys');
  if (Number(rows[0]?.foreign_keys) !== 1) {
    throw new DbError('SQLite foreign-key enforcement is off on this connection', 'foreign_keys_off');
  }
}

export interface MigrateHooks {
  /** Called once before any pending migration runs (e.g. to write a safety export). */
  beforeMigrate?: (from: number, to: number) => Promise<void>;
}

/**
 * Applies pending migrations in order, each inside its own transaction together
 * with the `user_version` bump. A failure leaves the database at the last fully
 * applied version; the thrown DbError says which versions were applied.
 */
export async function migrate(
  db: Db,
  migrations: readonly Migration[],
  hooks: MigrateHooks = {},
): Promise<{ from: number; to: number }> {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  sorted.forEach((m, i) => {
    if (m.version !== i + 1) throw new DbError(`Migration versions must be 1..n without gaps (got ${m.version} at ${i})`, 'migration_failed');
  });

  const from = await userVersion(db);
  const to = sorted.length ? sorted[sorted.length - 1]!.version : from;
  const pending = sorted.filter((m) => m.version > from);
  if (!pending.length) return { from, to: from };

  await hooks.beforeMigrate?.(from, to);

  let appliedThrough = from;
  for (const m of pending) {
    try {
      await db.tx(async (t) => {
        await m.up(t);
        await t.execute(`PRAGMA user_version = ${m.version}`);
      });
      appliedThrough = m.version;
    } catch (cause) {
      throw new DbError(`Migration ${m.version} (${m.name}) failed`, 'migration_failed', cause, { from, to, failedVersion: m.version, appliedThrough });
    }
  }
  return { from, to };
}
