import type { ReportResults, ReportRules } from '@/domain/report';
import type { Calendar, LocalDate, Sex } from '@/domain/types';
import { newId, nowIso } from '../ids';
import type { DbExecutor } from '../types';

export type ReportState = 'insufficient' | 'complete' | 'stale';

export interface StoredReport {
  id: string;
  seriesId: string;
  calendar: Calendar;
  periodKey: string;
  periodStart: LocalDate;
  periodEnd: LocalDate;
  state: ReportState;
  calcVersion: number;
  rulesKey: string;
  inputs: ReportInputs;
  sourceFingerprint: string;
  results: ReportResults;
  computedAt: string;
  revisionCount: number;
}

/** What the report was computed under (retained so recomputation uses the same rules). */
export interface ReportInputs {
  rules: ReportRules;
  restingHrRows: Array<[LocalDate, number]>;
  bodyweightBasis: { weighIns: number; fallbackUsed: boolean };
  /** The sex the report was computed for (TRIMP coefficients and the strength targets in `rules`). Absent in reports computed before it was recorded. */
  sex?: Sex;
}

interface Row {
  id: string;
  series_id: string;
  calendar: Calendar;
  period_key: string;
  period_start: string;
  period_end: string;
  state: ReportState;
  calc_version: number;
  rules_key: string;
  inputs_json: string;
  source_fingerprint: string;
  results_json: string;
  computed_at: string;
  revision_count: number;
}

const fromRow = (r: Row): StoredReport => ({
  id: r.id,
  seriesId: r.series_id,
  calendar: r.calendar,
  periodKey: r.period_key,
  periodStart: r.period_start,
  periodEnd: r.period_end,
  state: r.state,
  calcVersion: r.calc_version,
  rulesKey: r.rules_key,
  inputs: JSON.parse(r.inputs_json) as ReportInputs,
  sourceFingerprint: r.source_fingerprint,
  results: JSON.parse(r.results_json) as ReportResults,
  computedAt: r.computed_at,
  revisionCount: r.revision_count,
});

const SELECT = `SELECT r.*, (SELECT COUNT(*) FROM report_revision v WHERE v.report_id = r.id) AS revision_count FROM report r`;

export const reportRepo = {
  async get(db: DbExecutor, seriesId: string, periodKey: string): Promise<StoredReport | null> {
    const rows = await db.query<Row>(`${SELECT} WHERE r.series_id = ? AND r.period_key = ?`, [seriesId, periodKey]);
    return rows[0] ? fromRow(rows[0]) : null;
  },

  async listAll(db: DbExecutor): Promise<StoredReport[]> {
    const rows = await db.query<Row>(`${SELECT} ORDER BY r.period_start DESC`);
    return rows.map(fromRow);
  },

  async insert(db: DbExecutor, r: { seriesId: string; results: ReportResults; inputs: ReportInputs; sourceFingerprint: string }): Promise<StoredReport> {
    const id = newId();
    const ts = nowIso();
    const state: ReportState = r.results.eligibility.eligible ? 'complete' : 'insufficient';
    await db.run(
      `INSERT INTO report (id, series_id, calendar, period_key, period_start, period_end, state, calc_version, rules_key, inputs_json, source_fingerprint, results_json, computed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, r.seriesId, r.results.period.calendar, r.results.period.key, r.results.period.start, r.results.period.end, state, r.results.calcVersion, r.results.rulesKey, JSON.stringify(r.inputs), r.sourceFingerprint, JSON.stringify(r.results), ts, ts, ts],
    );
    return (await reportRepo.get(db, r.seriesId, r.results.period.key))!;
  },

  /** Replaces the results, keeping the previous values as a revision. */
  async recompute(db: DbExecutor, existing: StoredReport, next: { results: ReportResults; inputs: ReportInputs; sourceFingerprint: string }): Promise<StoredReport> {
    return db.tx(async (t) => {
      await t.run(
        'INSERT INTO report_revision (id, report_id, calc_version, rules_key, inputs_json, source_fingerprint, results_json, computed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [newId(), existing.id, existing.calcVersion, existing.rulesKey, JSON.stringify(existing.inputs), existing.sourceFingerprint, JSON.stringify(existing.results), existing.computedAt, nowIso()],
      );
      const state: ReportState = next.results.eligibility.eligible ? 'complete' : 'insufficient';
      // Calendar and bounds are rewritten from the computed period, so an imported row with inconsistent metadata is corrected, not perpetuated.
      const p = next.results.period;
      await t.run(
        'UPDATE report SET state = ?, calendar = ?, period_key = ?, period_start = ?, period_end = ?, calc_version = ?, rules_key = ?, inputs_json = ?, source_fingerprint = ?, results_json = ?, computed_at = ?, updated_at = ? WHERE id = ?',
        [state, p.calendar, p.key, p.start, p.end, next.results.calcVersion, next.results.rulesKey, JSON.stringify(next.inputs), next.sourceFingerprint, JSON.stringify(next.results), nowIso(), nowIso(), existing.id],
      );
      return (await reportRepo.get(t, existing.seriesId, p.key))!;
    });
  },

  async markStale(db: DbExecutor, id: string): Promise<void> {
    await db.run("UPDATE report SET state = 'stale', updated_at = ? WHERE id = ?", [nowIso(), id]);
  },

  async markAllStale(db: DbExecutor): Promise<void> {
    await db.run("UPDATE report SET state = 'stale', updated_at = ? WHERE state <> 'stale'", [nowIso()]);
  },
};
