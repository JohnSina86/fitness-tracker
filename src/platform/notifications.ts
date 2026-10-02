import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { Mutex } from '@/db/mutex';
import { checkinRepo, isCheckinComplete } from '@/db/repos/checkin';
import type { Profile } from '@/db/repos/profile';
import type { DbExecutor } from '@/db/types';
import { addDays } from '@/domain/calendar';
import i18n from '@/i18n';
import { fmtMonth } from '@/i18n/format';
import { clock } from './clock';
import { HORIZON_DAYS, planReconcile, type Desired, type PendingLite } from './notificationPlan';

export { checkinId, nextReportNoticeDate, reportId } from './notificationPlan';

/**
 * Reminder strategy: dated one-shot, inexact notifications for the next
 * HORIZON_DAYS plus one monthly-report notice, reconciled selectively (see
 * `planReconcile`) on launch, resume, settings change, check-in save and import.
 * All scheduling work is serialized and superseded runs are discarded.
 */
const native = () => Capacitor.isNativePlatform();
const queue = new Mutex();
let generation = 0;

export type PermissionState = 'granted' | 'denied' | 'unavailable';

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

export async function permissionState(): Promise<PermissionState> {
  if (!native()) return 'unavailable';
  try {
    const s = await LocalNotifications.checkPermissions();
    return s.display === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/** Bump when notification copy changes, so pending alarms get re-worded. */
const COPY_VERSION = 1;
const signature = (profile: Profile) => `${profile.language}|${COPY_VERSION}`;

async function readPending(): Promise<PendingLite[]> {
  const res = await LocalNotifications.getPending();
  return res.notifications.map((n) => {
    const at = (n.schedule as { at?: string | Date } | undefined)?.at;
    const ms = at ? new Date(at).getTime() : NaN;
    const sig = (n.extra as { sig?: unknown } | undefined)?.sig;
    return { id: n.id, at: Number.isFinite(ms) ? ms : null, sig: typeof sig === 'string' ? sig : null };
  });
}

function toSchema(d: Desired, profile: Profile): LocalNotificationSchema {
  const t = i18n.getFixedT(profile.language);
  const last = d.kind === 'checkin' && d.date === addDays(clock.get().today(), HORIZON_DAYS);
  return d.kind === 'checkin'
    ? {
        id: d.id,
        title: t('notify.checkinTitle'),
        body: last ? t('notify.checkinBodyLast') : t('notify.checkinBody'),
        schedule: { at: d.at, allowWhileIdle: true },
        // Inexact on purpose (plugin default is exact and opens the exact-alarm settings page).
        isExactNotification: false,
        extra: { route: '/checkin', sig: d.sig },
      }
    : {
        id: d.id,
        title: t('notify.reportTitle'),
        body: t('notify.reportBody', { month: fmtMonth(addDays(d.date, -1), profile.reportCalendar, profile.language) }),
        schedule: { at: d.at, allowWhileIdle: true },
        isExactNotification: false,
        extra: { route: '/report', sig: d.sig },
      };
}

/** Reconciles the schedule. Safe to call often; concurrent calls are serialized and superseded ones skipped. */
export async function reconcileNotifications(db: DbExecutor, profile: Profile): Promise<void> {
  if (!native()) return;
  const mine = ++generation;
  await queue.run(async () => {
    if (mine !== generation) return;
    try {
      const pending = await readPending();
      if (!(await ensurePermission())) {
        const ours = pending.filter((p) => p.id >= 1_000_000 && p.id < 3_000_000).map((p) => ({ id: p.id }));
        if (ours.length) await LocalNotifications.cancel({ notifications: ours });
        return;
      }
      const c = clock.get();
      const today = c.today();
      const todayDone = isCheckinComplete(await checkinRepo.get(db, today));
      if (mine !== generation) return;

      const plan = planReconcile({
        pending,
        now: c.now(),
        today,
        notifyTime: profile.notifyTime,
        notifyEnabled: profile.notifyEnabled,
        todayDone,
        calendar: profile.reportCalendar,
        sig: signature(profile),
      });
      if (plan.cancel.length) await LocalNotifications.cancel({ notifications: plan.cancel.map((id) => ({ id })) });
      if (plan.schedule.length) await LocalNotifications.schedule({ notifications: plan.schedule.map((d) => toSchema(d, profile)) });
    } catch (e) {
      console.warn('notification reconcile failed', e);
    }
  });
}

/** After a check-in save: a full (selective) reconcile; no shortcut path can supersede a pending rebuild. */
export async function onCheckinSaved(db: DbExecutor, profile: Profile, _complete: boolean): Promise<void> {
  return reconcileNotifications(db, profile);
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
