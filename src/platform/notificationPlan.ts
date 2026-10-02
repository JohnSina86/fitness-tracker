import { diffDays, nextPeriod, periodContaining, toDate } from '@/domain/calendar';
import type { Calendar, LocalDate } from '@/domain/types';

/**
 * Pure planning for reminder reconciliation. Kept free of Capacitor so the
 * edge cases (overdue-but-undelivered alarms, disabled reminders, completed
 * check-ins) are unit-testable.
 */
export const HORIZON_DAYS = 14;
const EPOCH: LocalDate = '2020-01-01';
export const CHECKIN_BASE = 1_000_000;
export const REPORT_BASE = 2_000_000;
export const ID_END = 3_000_000;

export const checkinId = (d: LocalDate) => CHECKIN_BASE + diffDays(EPOCH, d);
export const reportId = (d: LocalDate) => REPORT_BASE + diffDays(EPOCH, d);
export const isOurs = (id: number) => id >= CHECKIN_BASE && id < ID_END;

export function atTime(date: LocalDate, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const at = toDate(date);
  at.setHours(h, m, 0, 0);
  return at;
}

/** The next 1st-of-month notice: this month's 1st if its time is still ahead, else next month's. */
export function nextReportNoticeDate(today: LocalDate, now: Date, notifyTime: string, calendar: Calendar): LocalDate {
  const current = periodContaining(today, calendar);
  if (atTime(current.start, notifyTime) > now) return current.start;
  return nextPeriod(current).start;
}

export interface Desired {
  id: number;
  kind: 'checkin' | 'report';
  date: LocalDate;
  at: Date;
  /** Content signature (language etc.); a pending alarm with another signature is replaced. */
  sig: string;
}

export interface PendingLite {
  id: number;
  /** Scheduled time in ms, when the platform reports it. */
  at: number | null;
  /** Signature stored in `extra` when we scheduled it; null if unknown. */
  sig: string | null;
}

export interface PlanInput {
  pending: PendingLite[];
  now: Date;
  today: LocalDate;
  notifyTime: string;
  notifyEnabled: boolean;
  todayDone: boolean;
  calendar: Calendar;
  /** Anything that changes the rendered text: language (and later, copy version). */
  sig: string;
}

export interface Plan {
  cancel: number[];
  schedule: Desired[];
  /** Pending ids kept as they are (unchanged, or overdue but still wanted). */
  keep: number[];
}

export function desiredNotifications(input: Omit<PlanInput, 'pending'>): Desired[] {
  const { now, today, notifyTime, notifyEnabled, todayDone, calendar, sig } = input;
  const out: Desired[] = [];
  if (notifyEnabled) {
    for (let i = 0; i <= HORIZON_DAYS; i++) {
      const date = addDaysLocal(today, i);
      const at = atTime(date, notifyTime);
      if (at <= now || (i === 0 && todayDone)) continue;
      // The last reminder of the horizon carries different wording; that is part of its content signature,
      // so when tomorrow's reconcile makes it an ordinary day it is re-worded instead of kept.
      out.push({ id: checkinId(date), kind: 'checkin', date, at, sig: i === HORIZON_DAYS ? `${sig}|last` : sig });
    }
  }
  const noticeDate = nextReportNoticeDate(today, now, notifyTime, calendar);
  out.push({ id: reportId(noticeDate), kind: 'report', date: noticeDate, at: atTime(noticeDate, notifyTime), sig });
  return out;
}

function addDaysLocal(d: LocalDate, n: number): LocalDate {
  const date = toDate(d);
  date.setDate(date.getDate() + n);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Selective reconciliation:
 * - a pending notification that is still desired is kept only when its time
 *   and content signature are unchanged; otherwise it is re-scheduled in place;
 * - a pending notification whose scheduled time has actually passed is kept
 *   (never replayed, never re-worded) when the current rules still want it
 *   (today's reminder while today is incomplete; the current period's report
 *   notice), because "overdue" does not mean "delivered";
 * - everything else of ours is cancelled, including an alarm at a future time
 *   that is no longer desired (e.g. today's 20:00 after the time moved to 09:00).
 */
export function planReconcile(input: PlanInput): Plan {
  const desired = desiredNotifications(input);
  const desiredById = new Map(desired.map((d) => [d.id, d]));
  const nowMs = input.now.getTime();
  const currentStart = periodContaining(input.today, input.calendar).start;
  const stillWantedIfOverdue = new Set<number>();
  if (input.notifyEnabled && !input.todayDone) stillWantedIfOverdue.add(checkinId(input.today));
  stillWantedIfOverdue.add(reportId(currentStart));

  const cancel: number[] = [];
  const keep: number[] = [];
  for (const p of input.pending) {
    if (!isOurs(p.id)) continue;
    // Overdue preservation comes first: a still-wanted alarm whose time has passed
    // is never replaced, even if the new configured time makes its id "desired"
    // again (09:00 → 20:00 after 09:00). Replacing it could replay a delivered one.
    const overdue = p.at !== null && p.at <= nowMs;
    if (overdue && stillWantedIfOverdue.has(p.id)) {
      keep.push(p.id);
      continue;
    }
    const d = desiredById.get(p.id);
    if (d) {
      if (p.at === d.at.getTime() && p.sig === d.sig) keep.push(p.id);
      // else: left in `schedule` below, which replaces it in place.
      continue;
    }
    cancel.push(p.id);
  }

  const schedule = desired.filter((d) => !keep.includes(d.id));
  return { cancel, schedule, keep };
}
