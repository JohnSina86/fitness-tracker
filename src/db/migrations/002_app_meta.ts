import type { Migration } from '../types';

/** App-level state that is NOT part of a backup (survives import/restore): e.g. the id of the last committed import. */
export const appMeta: Migration = {
  version: 2,
  name: 'app_meta',
  async up(db) {
    await db.execute(`
      CREATE TABLE app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  },
};
