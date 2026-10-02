import { assertForeignKeys, migrate } from './migrate';
import { MIGRATIONS } from './migrations';
import type { Db } from './types';

/**
 * Opens a database and brings it to the current schema.
 * `beforeMigrate` is where the platform layer writes a safety export.
 */
export async function prepareDb(db: Db, beforeMigrate?: (from: number, to: number) => Promise<void>): Promise<Db> {
  await assertForeignKeys(db);
  await migrate(db, MIGRATIONS, beforeMigrate ? { beforeMigrate } : {});
  return db;
}
