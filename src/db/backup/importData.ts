import { MIGRATIONS } from '../migrations';
import type { Db } from '../types';
import type { BackupEnvelope, Row } from './exportData';
import { BACKUP_FORMAT, BACKUP_TABLES, BACKUP_VERSION, type ColumnSpec } from './schema';

export type Validation = { ok: true; envelope: BackupEnvelope; counts: Record<string, number> } | { ok: false; errors: string[] };

const MAX_ERRORS = 20;

function checkValue(v: unknown, spec: ColumnSpec): string | null {
  if (v === null || v === undefined) return spec.nullable ? null : 'is null';
  if (spec.type === 'text') {
    if (typeof v !== 'string') return 'must be text';
    if (spec.enum && !spec.enum.includes(v)) return `must be one of ${spec.enum.join('|')}`;
    return null;
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'must be a number';
  if (spec.type === 'int' && !Number.isInteger(v)) return 'must be an integer';
  if (spec.range && (v < spec.range[0] || v > spec.range[1])) return `must be within ${spec.range[0]}..${spec.range[1]}`;
  return null;
}

/**
 * Validates the whole file: envelope, table shapes, column types/ranges,
 * primary-key uniqueness, foreign-key references and the cross-row rules the
 * database cannot express. Nothing touches the DB.
 */
export function validateBackup(input: unknown): Validation {
  const errors: string[] = [];
  const err = (m: string) => {
    if (errors.length < MAX_ERRORS) errors.push(m);
  };

  if (!input || typeof input !== 'object') return { ok: false, errors: ['Not a backup object'] };
  const env = input as Partial<BackupEnvelope>;
  if (env.format !== BACKUP_FORMAT) return { ok: false, errors: [`Unknown format "${String(env.format)}"`] };
  if (typeof env.version !== 'number' || env.version > BACKUP_VERSION) return { ok: false, errors: [`Unsupported backup version ${String(env.version)}`] };
  if (typeof env.schemaVersion !== 'number' || env.schemaVersion > MIGRATIONS.length) {
    return { ok: false, errors: [`Backup schema ${String(env.schemaVersion)} is newer than this app (${MIGRATIONS.length})`] };
  }
  if (!env.data || typeof env.data !== 'object') return { ok: false, errors: ['Missing data'] };

  const data = env.data as Record<string, unknown>;
  const known = new Set(BACKUP_TABLES.map((t) => t.name));
  for (const k of Object.keys(data)) if (!known.has(k)) err(`Unknown table "${k}"`);

  const pkSets = new Map<string, Set<string>>();
  const counts: Record<string, number> = {};

  for (const t of BACKUP_TABLES) {
    const rows = data[t.name] ?? [];
    if (!Array.isArray(rows)) {
      err(`${t.name}: not an array`);
      continue;
    }
    counts[t.name] = rows.length;
    const pks = new Set<string>();
    pkSets.set(t.name, pks);
    const colNames = Object.keys(t.columns);

    rows.forEach((row: unknown, i) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return err(`${t.name}[${i}]: not an object`);
      const r = row as Record<string, unknown>;
      for (const k of Object.keys(r)) if (!(k in t.columns)) err(`${t.name}[${i}]: unknown column "${k}"`);
      for (const c of colNames) {
        const problem = checkValue(r[c], t.columns[c]!);
        if (problem) err(`${t.name}[${i}].${c} ${problem}`);
      }
      const pk = t.pk.map((c) => String(r[c])).join('\u0000');
      if (pks.has(pk)) err(`${t.name}[${i}]: duplicate key ${t.pk.map((c) => r[c]).join('/')}`);
      pks.add(pk);
      for (const [col, ref] of Object.entries(t.fks ?? {})) {
        const v = r[col];
        if (v === null || v === undefined || ref === t.name) continue; // self-references checked below
        if (!pkSets.get(ref)?.has(String(v))) err(`${t.name}[${i}].${col} references missing ${ref} ${String(v)}`);
      }
    });

    for (const [col, ref] of Object.entries(t.fks ?? {})) {
      if (ref !== t.name) continue;
      rows.forEach((row: unknown, i) => {
        const v = (row as Record<string, unknown>)[col];
        if (v !== null && v !== undefined && !pks.has(String(v))) err(`${t.name}[${i}].${col} references missing ${ref} ${String(v)}`);
      });
    }
  }

  // Cross-row rule: a completed workout must contain at least one performed entry.
  if (!errors.length) crossRowChecks(data as Record<string, Row[]>, err);

  if (errors.length) return { ok: false, errors };
  return { ok: true, envelope: env as BackupEnvelope, counts };
}

function crossRowChecks(data: Record<string, Row[]>, err: (m: string) => void) {
  const weByWorkout = new Map<string, string[]>();
  for (const we of data.workout_exercise ?? []) {
    const list = weByWorkout.get(String(we.workout_id)) ?? [];
    list.push(String(we.id));
    weByWorkout.set(String(we.workout_id), list);
  }
  const performedWe = new Set<string>();
  for (const s of data.set_entry ?? []) {
    if (s.set_type === 'working' && s.reps !== null && s.reps !== undefined) performedWe.add(String(s.workout_exercise_id));
    if (s.set_type === 'working' && s.seconds !== null && s.seconds !== undefined) performedWe.add(String(s.workout_exercise_id));
  }
  for (const c of data.cardio_entry ?? []) {
    if (c.duration_min !== null && c.duration_min !== undefined) performedWe.add(String(c.workout_exercise_id));
  }
  (data.workout ?? []).forEach((w, i) => {
    if (w.status !== 'completed') return;
    const entries = weByWorkout.get(String(w.id)) ?? [];
    if (!entries.some((id) => performedWe.has(id))) err(`workout[${i}] (${String(w.id)}) is completed but has no performed entry`);
  });
}

/**
 * Replaces all data with the backup in ONE transaction. Any failure rolls back
 * and leaves the existing data untouched. Imported reports are untrusted
 * caches and are marked `stale` so they are recomputed on next open. The
 * caller is responsible for the pre-import safety export.
 */
export async function importAll(db: Db, envelope: BackupEnvelope): Promise<void> {
  await db.tx(async (t) => {
    for (const table of [...BACKUP_TABLES].reverse()) await t.run(`DELETE FROM ${table.name}`);
    for (const table of BACKUP_TABLES) {
      const rows = envelope.data[table.name] ?? [];
      const cols = Object.keys(table.columns);
      const sql = `INSERT INTO ${table.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
      for (const row of rows) await t.run(sql, cols.map((c) => (row as Row)[c] ?? null));
    }
    await t.run("UPDATE report SET state = 'stale', updated_at = ? WHERE state <> 'stale'", [new Date().toISOString()]);
  });
}
