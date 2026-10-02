import { isLocalDate, periodContaining } from '@/domain/calendar';
import { isPerformedCardio, isPerformedSet } from '@/domain/performed';
import type { Calendar, SetType, TrackingMode } from '@/domain/types';
import { MIGRATIONS } from '../migrations';
import type { DbExecutor } from '../types';
import type { BackupEnvelope, Row } from './exportData';
import { BACKUP_FORMAT, BACKUP_TABLES, BACKUP_VERSION, checkValue } from './schema';

export type Validation = { ok: true; envelope: BackupEnvelope; counts: Record<string, number> } | { ok: false; errors: string[] };

const MAX_ERRORS = 20;

/**
 * Validates the whole file: envelope, table inventory, table shapes, column
 * types/ranges/dates/embedded JSON, primary-key uniqueness, foreign-key
 * references and the cross-row rules the database cannot express. Nothing
 * touches the DB.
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
  if (typeof env.exportedAt !== 'string' || !env.exportedAt) return { ok: false, errors: ['Missing exportedAt'] };
  if (!env.data || typeof env.data !== 'object') return { ok: false, errors: ['Missing data'] };

  const data = env.data as Record<string, unknown>;
  const known = new Set(BACKUP_TABLES.map((t) => t.name));
  for (const k of Object.keys(data)) if (!known.has(k)) err(`Unknown table "${k}"`);

  const pkSets = new Map<string, Set<string>>();
  const counts: Record<string, number> = {};

  for (const t of BACKUP_TABLES) {
    const rows = data[t.name];
    if (!Array.isArray(rows)) {
      err(rows === undefined ? `${t.name}: table missing` : `${t.name}: not an array`);
      continue;
    }
    counts[t.name] = rows.length;
    if (t.name === 'profile' && rows.length !== 1) err(`profile: must have exactly one row (has ${rows.length})`);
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

  if (!errors.length) crossRowChecks(data as Record<string, Row[]>, err);

  if (errors.length) return { ok: false, errors };
  return { ok: true, envelope: env as BackupEnvelope, counts };
}

/**
 * Exercise semantics the app's writers enforce (`exerciseRepo.validate`), so a
 * file cannot smuggle in what the UI refuses: cardio type ⇔ cardio mode, a
 * benchmark only on a barbell weighted lift, a primary muscle on resistance
 * work, rep_min ≤ rep_max, at least one revision per exercise, and the latest
 * revision agreeing with the exercise row (history is read through revisions).
 */
function exerciseChecks(data: Record<string, Row[]>, err: (m: string) => void) {
  const semantic = (label: string, r: Row, hasPrimary: boolean) => {
    if ((r.type === 'cardio') !== (r.tracking_mode === 'cardio')) err(`${label} type/tracking mode mismatch`);
    if (r.benchmark !== null && r.benchmark !== undefined && !(r.equipment === 'barbell' && r.tracking_mode === 'weighted')) err(`${label} benchmark requires a barbell weighted lift`);
    if (r.type === 'resistance' && !hasPrimary) err(`${label} needs a primary muscle`);
  };
  const primaryByExercise = new Set<string>();
  const muscleMapByExercise = new Map<string, string>();
  const canonical = (pairs: Array<[string, string]>) => JSON.stringify([...pairs].sort((a, b) => a[0].localeCompare(b[0])));
  {
    const byExercise = new Map<string, Array<[string, string]>>();
    for (const m of data.exercise_muscle ?? []) {
      if (m.role === 'primary') primaryByExercise.add(String(m.exercise_id));
      const list = byExercise.get(String(m.exercise_id)) ?? [];
      list.push([String(m.muscle), String(m.role)]);
      byExercise.set(String(m.exercise_id), list);
    }
    for (const [id, pairs] of byExercise) muscleMapByExercise.set(id, canonical(pairs));
  }
  const revisions = new Map<string, Row[]>();
  const revisionMuscles = new Map<string, string>();
  (data.exercise_revision ?? []).forEach((r, i) => {
    let hasPrimary = false;
    try {
      const pairs = JSON.parse(String(r.muscles_json)) as Array<[string, string]>;
      hasPrimary = pairs.some((m) => m[1] === 'primary');
      if (new Set(pairs.map((m) => m[0])).size !== pairs.length) err(`exercise_revision[${i}] muscles_json repeats a muscle`);
      revisionMuscles.set(String(r.id), canonical(pairs));
    } catch {
      /* already reported by the column check */
    }
    semantic(`exercise_revision[${i}]`, r, hasPrimary);
    const list = revisions.get(String(r.exercise_id)) ?? [];
    list.push(r);
    revisions.set(String(r.exercise_id), list);
  });
  (data.exercise ?? []).forEach((e, i) => {
    semantic(`exercise[${i}]`, e, primaryByExercise.has(String(e.id)));
    if (Number(e.rep_min) > Number(e.rep_max)) err(`exercise[${i}] rep_min exceeds rep_max`);
    const revs = revisions.get(String(e.id));
    if (!revs?.length) return err(`exercise[${i}] (${String(e.id)}) has no revision`);
    const latest = revs.reduce((a, b) => (Number(b.revision) > Number(a.revision) ? b : a));
    for (const col of ['type', 'tracking_mode', 'equipment', 'benchmark'] as const) {
      if ((latest[col] ?? null) !== (e[col] ?? null)) err(`exercise[${i}] latest revision ${col} does not match the exercise`);
    }
    // The library (exercise_muscle) and what new workouts record (latest muscles_json) must agree.
    const latestMuscles = revisionMuscles.get(String(latest.id));
    if (latestMuscles !== undefined && latestMuscles !== (muscleMapByExercise.get(String(e.id)) ?? '[]')) err(`exercise[${i}] latest revision muscles do not match exercise_muscle`);
  });
}

/**
 * Rules the schema cannot express, applied with the same predicate the app
 * uses: an entry's revision decides its tracking mode; set rows belong only to
 * non-cardio entries and cardio rows only to cardio entries; a completed
 * workout must contain at least one performed entry.
 */
/**
 * The series timeline the app's writers produce: exactly one open series, on
 * the profile's calendar, series in start order without overlap, each closed
 * one ending on or after its start, and the first starting no earlier than
 * the profile was created. Without this an accepted file could leave the app
 * with no series (no reports ever) or two open ones.
 */
function seriesChecks(data: Record<string, Row[]>, err: (m: string) => void) {
  const profile = data.profile?.[0];
  const series = [...(data.report_series ?? [])].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  const open = series.filter((s) => s.end_date === null || s.end_date === undefined);
  if (open.length !== 1) return err(`report_series: expected exactly one open series, found ${open.length}`);
  if (profile && open[0]!.calendar !== profile.report_calendar) err(`report_series: the open series calendar (${String(open[0]!.calendar)}) differs from the profile (${String(profile.report_calendar)})`);
  if (profile && series[0] && String(series[0].start_date) < String(profile.created_local_date)) err('report_series[0] starts before the profile was created');
  series.forEach((s, i) => {
    if (s.end_date !== null && s.end_date !== undefined && String(s.end_date) < String(s.start_date)) err(`report_series[${i}] ends before it starts`);
    const next = series[i + 1];
    if (!next) return;
    if (s.end_date === null || s.end_date === undefined) err(`report_series[${i}] is open but another series follows it`);
    else if (String(next.start_date) <= String(s.end_date)) err(`report_series[${i + 1}] overlaps the previous series`);
  });
}

/** Stored report rows must describe a real period of their series' calendar: key, start and end as the calendar defines them. */
function reportChecks(data: Record<string, Row[]>, err: (m: string) => void) {
  const seriesById = new Map((data.report_series ?? []).map((s) => [String(s.id), s]));
  (data.report ?? []).forEach((r, i) => {
    const s = seriesById.get(String(r.series_id));
    if (!s) return; // dangling reference already reported
    if (r.calendar !== s.calendar) return err(`report[${i}] calendar differs from its series`);
    if (!isLocalDate(r.period_start)) return; // reported by the column check
    const p = periodContaining(r.period_start, r.calendar as Calendar);
    if (p.key !== r.period_key || p.start !== r.period_start || p.end !== r.period_end) err(`report[${i}] period ${String(r.period_key)} does not match the ${String(r.calendar)} month containing ${String(r.period_start)}`);
  });
}

function crossRowChecks(data: Record<string, Row[]>, err: (m: string) => void) {
  exerciseChecks(data, err);
  seriesChecks(data, err);
  reportChecks(data, err);
  const modeByRevision = new Map<string, TrackingMode>();
  for (const r of data.exercise_revision ?? []) modeByRevision.set(String(r.id), r.tracking_mode as TrackingMode);
  const modeByEntry = new Map<string, TrackingMode>();
  const weByWorkout = new Map<string, string[]>();
  for (const we of data.workout_exercise ?? []) {
    modeByEntry.set(String(we.id), modeByRevision.get(String(we.exercise_revision_id)) ?? 'weighted');
    const list = weByWorkout.get(String(we.workout_id)) ?? [];
    list.push(String(we.id));
    weByWorkout.set(String(we.workout_id), list);
  }
  const performedWe = new Set<string>();
  (data.set_entry ?? []).forEach((s, i) => {
    const mode = modeByEntry.get(String(s.workout_exercise_id))!;
    if (mode === 'cardio') return err(`set_entry[${i}] belongs to a cardio entry`);
    const like = { setType: s.set_type as SetType, reps: s.reps as number | null, loadKg: s.load_kg as number | null, seconds: s.seconds as number | null };
    if (isPerformedSet(mode, like)) performedWe.add(String(s.workout_exercise_id));
  });
  (data.cardio_entry ?? []).forEach((c, i) => {
    const mode = modeByEntry.get(String(c.workout_exercise_id))!;
    if (mode !== 'cardio') return err(`cardio_entry[${i}] belongs to a non-cardio entry`);
    if (isPerformedCardio({ durationMin: c.duration_min as number | null })) performedWe.add(String(c.workout_exercise_id));
  });
  (data.workout ?? []).forEach((w, i) => {
    if (w.status !== 'completed') return;
    const entries = weByWorkout.get(String(w.id)) ?? [];
    if (!entries.some((id) => performedWe.has(id))) err(`workout[${i}] (${String(w.id)}) is completed but has no performed entry`);
  });
}

/**
 * Replaces all data with the backup in ONE transaction. Any failure rolls back
 * and leaves the existing data untouched. Workouts are inserted without their
 * `source_workout_id` and linked afterwards, because the export orders rows by
 * id and a repeat can sort before its source (the FK is immediate). Imported
 * reports are untrusted caches and are marked `stale` so they are recomputed
 * on next open. The caller is responsible for the pre-import safety export.
 */
export async function importAll(db: DbExecutor, envelope: BackupEnvelope): Promise<void> {
  await db.tx(async (t) => {
    for (const table of [...BACKUP_TABLES].reverse()) await t.run(`DELETE FROM ${table.name}`);
    for (const table of BACKUP_TABLES) {
      const rows = envelope.data[table.name] ?? [];
      const cols = Object.keys(table.columns);
      const sql = `INSERT INTO ${table.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
      const deferred = table.name === 'workout' ? 'source_workout_id' : null;
      for (const row of rows) await t.run(sql, cols.map((c) => (c === deferred ? null : ((row as Row)[c] ?? null))));
      if (deferred) {
        for (const row of rows) {
          const src = (row as Row)[deferred];
          if (src !== null && src !== undefined) await t.run('UPDATE workout SET source_workout_id = ? WHERE id = ?', [src, (row as Row).id!]);
        }
      }
    }
    await t.run("UPDATE report SET state = 'stale', updated_at = ? WHERE state <> 'stale'", [new Date().toISOString()]);
  });
}
