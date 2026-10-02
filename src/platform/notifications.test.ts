import { describe, expect, it } from 'vitest';
import { atTime, checkinId, nextReportNoticeDate, planReconcile, reportId } from './notificationPlan';

const at = (d: string, h: number, m = 0) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)), h, m, 0);

describe('notification ids', () => {
  it('are date-stable and in disjoint ranges', () => {
    expect(checkinId('2026-10-02')).toBe(checkinId('2026-10-02'));
    expect(checkinId('2026-10-03') - checkinId('2026-10-02')).toBe(1);
    expect(reportId('2026-10-01')).toBeGreaterThan(checkinId('2099-12-31'));
    expect(reportId('2099-12-31')).toBeLessThan(3_000_000);
  });
});

describe('nextReportNoticeDate (R10)', () => {
  it('keeps this month’s 1st when its time is still ahead', () => {
    expect(nextReportNoticeDate('2026-11-01', at('2026-11-01', 8), '09:00', 'gregorian')).toBe('2026-11-01');
  });
  it('moves to next month once the 1st’s time has passed', () => {
    expect(nextReportNoticeDate('2026-11-01', at('2026-11-01', 10), '09:00', 'gregorian')).toBe('2026-12-01');
    expect(nextReportNoticeDate('2026-10-15', at('2026-10-15', 12), '09:00', 'gregorian')).toBe('2026-11-01');
  });
  it('uses the Jalali 1st for Jalali series', () => {
    expect(nextReportNoticeDate('2026-10-15', at('2026-10-15', 12), '09:00', 'jalali')).toBe('2026-10-23'); // 1 Aban 1405
  });
});

describe('planReconcile (R11, R17)', () => {
  const base = { now: at('2026-10-15', 12), today: '2026-10-15', notifyTime: '09:00', notifyEnabled: true, todayDone: false, calendar: 'gregorian' as const, sig: 'en|1' };
  const asPending = (p: ReturnType<typeof planReconcile>) => p.schedule.map((d) => ({ id: d.id, at: d.at.getTime(), sig: d.sig }));

  it('from nothing pending: schedules the next 14 days (today skipped, its time has passed) and the next 1st', () => {
    const p = planReconcile({ ...base, pending: [] });
    expect(p.cancel).toEqual([]);
    expect(p.schedule.filter((d) => d.kind === 'checkin').map((d) => d.date)).toEqual(
      Array.from({ length: 14 }, (_, i) => `2026-10-${String(16 + i).padStart(2, '0')}`),
    );
    expect(p.schedule.find((d) => d.kind === 'report')).toMatchObject({ date: '2026-11-01' });
  });

  it('keeps unchanged pending reminders and only schedules the missing ones', () => {
    const pending = asPending(planReconcile({ ...base, pending: [] }));
    const second = planReconcile({ ...base, pending });
    expect(second.schedule).toEqual([]);
    expect(second.cancel).toEqual([]);
    expect(second.keep.sort()).toEqual(pending.map((p) => p.id).sort());
  });

  it('re-schedules in place when the reminder time changed', () => {
    const pending = asPending(planReconcile({ ...base, pending: [] }));
    const changed = planReconcile({ ...base, notifyTime: '20:00', pending });
    expect(changed.cancel).toEqual([]);
    // Every pending one is re-scheduled, plus today's (20:00 is now ahead of 12:00).
    expect(changed.schedule).toHaveLength(pending.length + 1);
    expect(changed.schedule.map((d) => d.id)).toEqual(expect.arrayContaining(pending.map((p) => p.id)));
    expect(changed.schedule.find((d) => d.date === '2026-10-15')).toBeTruthy();
  });

  it('moving the time from 20:00 to 09:00 at noon cancels today’s future-but-obsolete 20:00 alarm (R18)', () => {
    const pending = asPending(planReconcile({ ...base, notifyTime: '20:00', pending: [] })); // includes today 20:00
    const todays = checkinId('2026-10-15');
    expect(pending.some((p) => p.id === todays)).toBe(true);
    const p = planReconcile({ ...base, notifyTime: '09:00', pending });
    expect(p.cancel).toContain(todays); // 09:00 already passed; the 20:00 alarm must not fire
    expect(p.keep).not.toContain(todays);
  });

  it('same for the current month’s report notice on the 1st (R18)', () => {
    const notice = { id: reportId('2026-11-01'), at: atTime('2026-11-01', '20:00').getTime(), sig: 'en|1' };
    const p = planReconcile({ ...base, now: at('2026-11-01', 12), today: '2026-11-01', notifyTime: '09:00', pending: [notice] });
    expect(p.cancel).toContain(notice.id);
    expect(p.schedule.find((d) => d.kind === 'report')).toMatchObject({ date: '2026-12-01' });
  });

  it('moving the time from 09:00 to 20:00 after 09:00 preserves the overdue alarms instead of replaying them (R20)', () => {
    const noon = { ...base, now: at('2026-11-01', 12), today: '2026-11-01' };
    const todays = { id: checkinId('2026-11-01'), at: atTime('2026-11-01', '09:00').getTime(), sig: 'en|1' };
    const notice = { id: reportId('2026-11-01'), at: atTime('2026-11-01', '09:00').getTime(), sig: 'en|1' };
    const p = planReconcile({ ...noon, notifyTime: '20:00', pending: [todays, notice] });
    expect(p.keep.sort()).toEqual([todays.id, notice.id].sort());
    expect(p.cancel).toEqual([]);
    expect(p.schedule.map((d) => d.id)).not.toContain(todays.id);
    expect(p.schedule.map((d) => d.id)).not.toContain(notice.id);
    // Tomorrow onward is still scheduled at the new time.
    expect(p.schedule.find((d) => d.date === '2026-11-02')).toMatchObject({ at: atTime('2026-11-02', '20:00') });
  });

  it('a language change re-schedules future reminders in place but never re-words an overdue one (R19)', () => {
    const pending = asPending(planReconcile({ ...base, pending: [] }));
    const overdueToday = { id: checkinId('2026-10-15'), at: atTime('2026-10-15', '09:00').getTime(), sig: 'en|1' };
    const p = planReconcile({ ...base, sig: 'fa|1', pending: [...pending, overdueToday] });
    expect(p.keep).toEqual([overdueToday.id]);
    expect(p.cancel).toEqual([]);
    expect(p.schedule.map((d) => d.id).sort()).toEqual(pending.map((x) => x.id).sort());
    expect(p.schedule.every((d) => d.sig === 'fa|1' || d.sig === 'fa|1|last')).toBe(true);
  });

  it('the last reminder of the horizon has its own signature, so it is re-worded once it is no longer last (I4-09)', () => {
    const first = planReconcile({ ...base, pending: [] });
    const lastDay = first.schedule.find((d) => d.kind === 'checkin' && d.date === '2026-10-29')!;
    expect(lastDay.sig).toBe('en|1|last');
    expect(first.schedule.filter((d) => d.kind === 'checkin' && d.sig === 'en|1|last')).toHaveLength(1);
    // A day later the same alarm is no longer the last one: its signature differs → re-scheduled in place.
    const next = planReconcile({ ...base, now: at('2026-10-16', 12), today: '2026-10-16', pending: asPending(first) });
    expect(next.schedule.map((d) => d.date)).toContain('2026-10-29');
    expect(next.schedule.find((d) => d.date === '2026-10-29')!.sig).toBe('en|1');
    expect(next.keep).not.toContain(checkinId('2026-10-29'));
  });

  it('an overdue, undelivered report notice is kept when a reconcile runs after its time (R17)', () => {
    // Nov 1 09:00 notice is pending (inexact delivery delayed); user saves a check-in at 09:01.
    const notice = { id: reportId('2026-11-01'), at: atTime('2026-11-01', '09:00').getTime(), sig: 'en|1' };
    const p = planReconcile({ ...base, now: at('2026-11-01', 9, 1), today: '2026-11-01', pending: [notice] });
    expect(p.cancel).not.toContain(notice.id);
    expect(p.keep).toContain(notice.id);
    // Next month's notice is scheduled alongside, not instead.
    expect(p.schedule.find((d) => d.kind === 'report')).toMatchObject({ date: '2026-12-01' });
  });

  it('an overdue today reminder is kept while today is incomplete, cancelled once complete', () => {
    const todays = { id: checkinId('2026-10-15'), at: atTime('2026-10-15', '09:00').getTime(), sig: 'en|1' };
    expect(planReconcile({ ...base, pending: [todays] }).keep).toContain(todays.id);
    expect(planReconcile({ ...base, todayDone: true, pending: [todays] }).cancel).toContain(todays.id);
  });

  it('disabling reminders cancels pending check-ins but keeps the report notice', () => {
    const pending = asPending(planReconcile({ ...base, pending: [] }));
    const off = planReconcile({ ...base, notifyEnabled: false, pending });
    expect(off.cancel.sort()).toEqual(pending.filter((p) => p.id < 2_000_000).map((p) => p.id).sort());
    expect(off.keep).toEqual([reportId('2026-11-01')]);
  });

  it('cancels obsolete reminders (yesterday’s undelivered one, a stale next-month notice) and ignores foreign ids', () => {
    const yesterday = { id: checkinId('2026-10-14'), at: atTime('2026-10-14', '09:00').getTime(), sig: 'en|1' };
    const staleNotice = { id: reportId('2026-12-01'), at: atTime('2026-12-01', '09:00').getTime(), sig: 'en|1' };
    const foreign = { id: 42, at: null, sig: null };
    const p = planReconcile({ ...base, pending: [yesterday, staleNotice, foreign] });
    expect(p.cancel.sort()).toEqual([yesterday.id, staleNotice.id].sort());
  });
});
