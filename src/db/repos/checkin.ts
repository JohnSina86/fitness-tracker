import { addDays } from '@/domain/calendar';
import type { LocalDate } from '@/domain/types';
import { nowIso } from '../ids';
import type { DbExecutor } from '../types';

/** Every measurement is nullable: missing stays missing. */
export interface Checkin {
  localDate: LocalDate;
  /** Last night, hours (0.5 steps). */
  sleepH: number | null;
  /** Yesterday's nap, hours (0.5 steps). */
  napH: number | null;
  /** Yesterday, litres (0.25 steps). */
  waterL: number | null;
  /** This morning, kg (0.1 steps). */
  weightKg: number | null;
  /** Yesterday, 1–10. */
  stress: number | null;
  /** Yesterday vs normal, 1 = far less … 5 = normal … 10 = far more. */
  intake: number | null;
  createdAt: string;
  updatedAt: string;
}

export type CheckinFields = Pick<Checkin, 'sleepH' | 'napH' | 'waterL' | 'weightKg' | 'stress' | 'intake'>;

export const CHECKIN_FIELDS: ReadonlyArray<keyof CheckinFields> = ['sleepH', 'napH', 'waterL', 'weightKg', 'stress', 'intake'];

export const isCheckinComplete = (c: Pick<Checkin, keyof CheckinFields> | null | undefined): boolean =>
  !!c && CHECKIN_FIELDS.every((f) => c[f] !== null);

interface Row {
  local_date: string;
  sleep_h: number | null;
  nap_h: number | null;
  water_l: number | null;
  weight_kg: number | null;
  stress: number | null;
  intake: number | null;
  created_at: string;
  updated_at: string;
}

const fromRow = (r: Row): Checkin => ({
  localDate: r.local_date,
  sleepH: r.sleep_h,
  napH: r.nap_h,
  waterL: r.water_l,
  weightKg: r.weight_kg,
  stress: r.stress,
  intake: r.intake,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const checkinRepo = {
  async get(db: DbExecutor, date: LocalDate): Promise<Checkin | null> {
    const rows = await db.query<Row>('SELECT * FROM checkin WHERE local_date = ?', [date]);
    return rows[0] ? fromRow(rows[0]) : null;
  },

  /** Inserts or merges the given fields; fields left undefined are untouched. */
  async upsert(db: DbExecutor, date: LocalDate, fields: Partial<CheckinFields>): Promise<Checkin> {
    const ts = nowIso();
    const v = (k: keyof CheckinFields) => (fields[k] === undefined ? null : fields[k]);
    await db.run(
      `INSERT INTO checkin (local_date, sleep_h, nap_h, water_l, weight_kg, stress, intake, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(local_date) DO UPDATE SET
         sleep_h   = CASE WHEN ? THEN excluded.sleep_h   ELSE sleep_h   END,
         nap_h     = CASE WHEN ? THEN excluded.nap_h     ELSE nap_h     END,
         water_l   = CASE WHEN ? THEN excluded.water_l   ELSE water_l   END,
         weight_kg = CASE WHEN ? THEN excluded.weight_kg ELSE weight_kg END,
         stress    = CASE WHEN ? THEN excluded.stress    ELSE stress    END,
         intake    = CASE WHEN ? THEN excluded.intake    ELSE intake    END,
         updated_at = excluded.updated_at`,
      [
        date, v('sleepH'), v('napH'), v('waterL'), v('weightKg'), v('stress'), v('intake'), ts, ts,
        ...CHECKIN_FIELDS.map((k) => (fields[k] === undefined ? 0 : 1)),
      ],
    );
    return (await this.get(db, date))!;
  },

  async range(db: DbExecutor, start: LocalDate, end: LocalDate): Promise<Checkin[]> {
    const rows = await db.query<Row>('SELECT * FROM checkin WHERE local_date BETWEEN ? AND ? ORDER BY local_date', [start, end]);
    return rows.map(fromRow);
  },

  /** Latest weigh-in strictly before `date`, within `lookbackDays`. */
  async latestWeightBefore(db: DbExecutor, date: LocalDate, lookbackDays: number): Promise<number | null> {
    const rows = await db.query<{ weight_kg: number }>(
      `SELECT weight_kg FROM checkin WHERE weight_kg IS NOT NULL AND local_date < ? AND local_date >= ?
       ORDER BY local_date DESC LIMIT 1`,
      [date, addDays(date, -lookbackDays)],
    );
    return rows[0]?.weight_kg ?? null;
  },

  async delete(db: DbExecutor, date: LocalDate): Promise<void> {
    await db.run('DELETE FROM checkin WHERE local_date = ?', [date]);
  },
};
