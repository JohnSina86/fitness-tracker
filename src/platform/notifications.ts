import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { checkinRepo, isCheckinComplete } from '@/db/repos/checkin';
import type { Profile } from '@/db/repos/profile';
import type { DbExecutor } from '@/db/types';
import { addDays, nextPeriod, periodContaining, toDate } from '@/domain/calendar';
import i18n from '@/i18n';
import { fmtMonth } from '@/i18n/format';
import { clock } from './clock';

/**
 * Reminder strategy: dated one-shot notifications for the next HORIZON_DAYS,
 * rebuilt ("reconciled") on launch, resume, settings change, check-in save and
 * import. Today's reminder is skipped once today's check-in is complete.
 * The monthly report notice has its own ID so a check-in never cancels it.
 */
const HORIZON_DAYS = 14;
const CHECKIN_ID_BASE = 1000; // 1000 … 1000 + HORIZON_DAYS
const REPORT_ID = 2000;

const native = () => Capacitor.isNativePlatform();

export async function ensurePermission(): Promise<boolean> {
  if (!native()) return false;
  try {
    let s = await LocalNotifications.checkPermissions();
    if (s.display === 'prompt' || s.display === 'prompt-with-rationale') s = await LocalNotifications.requestPermissions();
    return s.display === 'granted';
  } catch {
    return false;
  }
}

export async function permissionState(): Promise<'granted' | 'denied' | 'unavailable'> {
  if (!native()) return 'unavailable';
  try {
    const s = await LocalNotifications.checkPermissions();
    return s.display === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

function parseTime(hhmm: string): { h: number; m: number } {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return { h, m };
}

async function cancelOurs(): Promise<void> {
  const pending = await LocalNotifications.getPending();
  const ids = pending.notifications.filter((n) => (n.id >= CHECKIN_ID_BASE && n.id <= CHECKIN_ID_BASE + HORIZON_DAYS) || n.id === REPORT_ID).map((n) => ({ id: n.id }));
  if (ids.length) await LocalNotifications.cancel({ notifications: ids });
}

/** Rebuilds the schedule from scratch. Safe to call often. */
export async function reconcileNotifications(db: DbExecutor, profile: Profile): Promise<void> {
  if (!native()) return;
  try {
    await cancelOurs();
    if (!(await ensurePermission())) return;

    const t = i18n.getFixedT(profile.language);
    const c = clock.get();
    const now = c.now();
    const today = c.today();
    const { h, m } = parseTime(profile.notifyTime);
    const list: LocalNotificationSchema[] = [];

    if (profile.notifyEnabled) {
      const todayDone = isCheckinComplete(await checkinRepo.get(db, today));
      for (let i = 0; i <= HORIZON_DAYS; i++) {
        const date = addDays(today, i);
        const at = toDate(date);
        at.setHours(h, m, 0, 0);
        if (at <= now) continue;
        if (i === 0 && todayDone) continue;
        const last = i === HORIZON_DAYS;
        list.push({
          id: CHECKIN_ID_BASE + i,
          title: t('notify.checkinTitle'),
          body: last ? t('notify.checkinBodyLast') : t('notify.checkinBody'),
          schedule: { at, allowWhileIdle: true },
          extra: { route: '/checkin' },
        });
      }
    }

    // Next 1st-of-month in the report calendar (always scheduled; independent of the daily toggle).
    const next = nextPeriod(periodContaining(today, profile.reportCalendar));
    const reportAt = toDate(next.start);
    reportAt.setHours(h, m, 0, 0);
    if (reportAt > now) {
      list.push({
        id: REPORT_ID,
        title: t('notify.reportTitle'),
        body: t('notify.reportBody', { month: fmtMonth(addDays(next.start, -1), profile.reportCalendar, profile.language) }),
        schedule: { at: reportAt, allowWhileIdle: true },
        extra: { route: '/report' },
      });
    }

    if (list.length) await LocalNotifications.schedule({ notifications: list });
  } catch (e) {
    console.warn('notification reconcile failed', e);
  }
}

/** After a check-in save: drop today's reminder if the check-in is complete. */
export async function onCheckinSaved(db: DbExecutor, profile: Profile, complete: boolean): Promise<void> {
  if (!native()) return;
  if (complete) {
    try {
      await LocalNotifications.cancel({ notifications: [{ id: CHECKIN_ID_BASE }] });
    } catch {
      /* nothing pending */
    }
  } else {
    await reconcileNotifications(db, profile);
  }
}

/** Routes a tapped notification. Returns the unsubscribe. */
export function listenForTaps(navigate: (route: string) => void): () => void {
  if (!native()) return () => {};
  const handle = LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
    const route = (a.notification.extra as { route?: string } | undefined)?.route;
    if (route) navigate(route);
  });
  return () => void handle.then((h) => h.remove());
}
