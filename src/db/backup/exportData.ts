import type { DbExecutor } from '../types';
import { BACKUP_FORMAT, BACKUP_TABLES, BACKUP_VERSION } from './schema';

export type Row = Record<string, string | number | null>;

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT;
  version: number;
  schemaVersion: number;
  exportedAt: string;
  data: Record<string, Row[]>;
}

/** Plain JSON snapshot of every table, in schema order, read in one transaction. */
export async function exportAll(db: DbExecutor): Promise<BackupEnvelope> {
  return db.tx(async (t) => {
    const ver = await t.query<{ user_version: number }>('PRAGMA user_version');
    const data: Record<string, Row[]> = {};
    for (const table of BACKUP_TABLES) {
      const cols = Object.keys(table.columns).join(', ');
      data[table.name] = await t.query<Row>(`SELECT ${cols} FROM ${table.name} ORDER BY ${table.pk.join(', ')}`);
    }
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      schemaVersion: Number(ver[0]?.user_version ?? 0),
      exportedAt: new Date().toISOString(),
      data,
    };
  });
}
