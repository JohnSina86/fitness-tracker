import { addDays } from '@/domain/calendar';
import type { Calendar, LocalDate } from '@/domain/types';
import { newId, nowIso } from '../ids';
import type { DbExecutor } from '../types';

/**
 * A report series is one stretch of time under one report calendar. Reports
 * belong to a series, so switching calendars never mixes periods: the current
 * series is closed at yesterday and a new one starts today.
 */
export interface ReportSeries {
  id: string;
  calendar: Calendar;
  startDate: LocalDate;
  endDate: LocalDate | null;
}

interface Row {
  id: string;
  calendar: Calendar;
  start_date: string;
  end_date: string | null;
}

export class SeriesError extends Error {
  constructor(public readonly code: 'backdated_switch' | 'same_day_with_reports') {
    super(code);
    this.name = 'SeriesError';
  }
}

const fromRow = (r: Row): ReportSeries => ({ id: r.id, calendar: r.calendar, startDate: r.start_date, endDate: r.end_date });

export const seriesRepo = {
  async current(db: DbExecutor): Promise<ReportSeries | null> {
    const rows = await db.query<Row>('SELECT * FROM report_series WHERE end_date IS NULL ORDER BY start_date DESC LIMIT 1');
    return rows[0] ? fromRow(rows[0]) : null;
  },

  async all(db: DbExecutor): Promise<ReportSeries[]> {
    return (await db.query<Row>('SELECT * FROM report_series ORDER BY start_date')).map(fromRow);
  },

  async start(db: DbExecutor, calendar: Calendar, startDate: LocalDate): Promise<ReportSeries> {
    const id = newId();
    await db.run('INSERT INTO report_series (id, calendar, start_date, end_date, created_at) VALUES (?, ?, ?, NULL, ?)', [id, calendar, startDate, nowIso()]);
    return { id, calendar, startDate, endDate: null };
  },

  /**
   * Switches calendars atomically: closes the open series at `today − 1` and
   * opens a new one from `today`. History is never deleted: a same-day switch
   * replaces the open series when it holds no reports and is refused when it
   * does (closing it on its own start day would overlap the new one, a
   * timeline the backup importer rejects); a switch dated before the open
   * series started (device clock moved back) is refused.
   */
  async switchCalendar(db: DbExecutor, calendar: Calendar, today: LocalDate): Promise<ReportSeries> {
    return db.tx(async (t) => {
      const cur = await seriesRepo.current(t);
      if (cur) {
        if (cur.calendar === calendar) return cur;
        if (today < cur.startDate) throw new SeriesError('backdated_switch');
        if (today === cur.startDate) {
          const reports = (await t.query<{ n: number }>('SELECT COUNT(*) AS n FROM report WHERE series_id = ?', [cur.id]))[0]?.n ?? 0;
          if (reports > 0) throw new SeriesError('same_day_with_reports');
          await t.run('DELETE FROM report_series WHERE id = ?', [cur.id]);
        } else {
          await t.run('UPDATE report_series SET end_date = ? WHERE id = ?', [addDays(today, -1), cur.id]);
        }
      }
      return seriesRepo.start(t, calendar, today);
    });
  },
};
