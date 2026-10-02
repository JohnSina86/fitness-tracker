import type { Calendar, Language, LocalDate, Sex } from '@/domain/types';
import { checkValue, columnSpec } from '../backup/schema';
import { nowIso } from '../ids';
import type { DbExecutor } from '../types';

export interface Profile {
  name: string;
  dob: LocalDate;
  heightCm: number;
  sex: Sex;
  language: Language;
  reportCalendar: Calendar;
  trainingScoreBias: number;
  cardioTargetWeekly: number;
  notifyTime: string;
  notifyEnabled: boolean;
  reducedMotion: boolean;
  tutorialSeen: boolean;
  createdLocalDate: LocalDate;
  createdAt: string;
  updatedAt: string;
}

export type ProfileCreate = Pick<Profile, 'name' | 'dob' | 'heightCm' | 'sex' | 'language' | 'reportCalendar' | 'createdLocalDate'> &
  Partial<Pick<Profile, 'trainingScoreBias' | 'cardioTargetWeekly' | 'notifyTime' | 'notifyEnabled' | 'reducedMotion'>>;

export type ProfilePatch = Partial<Omit<Profile, 'createdLocalDate' | 'createdAt' | 'updatedAt'>>;

interface Row {
  name: string;
  dob: string;
  height_cm: number;
  sex: Sex;
  language: Language;
  report_calendar: Calendar;
  training_score_bias: number;
  cardio_target_weekly: number;
  notify_time: string;
  notify_enabled: number;
  reduced_motion: number;
  tutorial_seen: number;
  created_local_date: string;
  created_at: string;
  updated_at: string;
}

const fromRow = (r: Row): Profile => ({
  name: r.name,
  dob: r.dob,
  heightCm: r.height_cm,
  sex: r.sex,
  language: r.language,
  reportCalendar: r.report_calendar,
  trainingScoreBias: r.training_score_bias,
  cardioTargetWeekly: r.cardio_target_weekly,
  notifyTime: r.notify_time,
  notifyEnabled: r.notify_enabled === 1,
  reducedMotion: r.reduced_motion === 1,
  tutorialSeen: r.tutorial_seen === 1,
  createdLocalDate: r.created_local_date,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const COLUMNS: Record<keyof ProfilePatch, string> = {
  name: 'name',
  dob: 'dob',
  heightCm: 'height_cm',
  sex: 'sex',
  language: 'language',
  reportCalendar: 'report_calendar',
  trainingScoreBias: 'training_score_bias',
  cardioTargetWeekly: 'cardio_target_weekly',
  notifyTime: 'notify_time',
  notifyEnabled: 'notify_enabled',
  reducedMotion: 'reduced_motion',
  tutorialSeen: 'tutorial_seen',
};

const toSql = (v: unknown) => (typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number));

export class ProfileError extends Error {
  constructor(public readonly detail: string) {
    super(`invalid_value: ${detail}`);
    this.name = 'ProfileError';
  }
}

/** The same column specs the backup validator applies, so every stored value can round-trip (integer bpm, bounded targets). */
function validateValues(table: 'profile' | 'resting_hr', values: Record<string, unknown>): void {
  for (const [col, v] of Object.entries(values)) {
    if (v === undefined) continue;
    const problem = checkValue(v, columnSpec(table, col));
    if (problem) throw new ProfileError(`${col} ${problem}`);
  }
}

export const profileRepo = {
  async get(db: DbExecutor): Promise<Profile | null> {
    const rows = await db.query<Row>('SELECT * FROM profile WHERE id = 1');
    return rows[0] ? fromRow(rows[0]) : null;
  },

  async create(db: DbExecutor, p: ProfileCreate): Promise<Profile> {
    const ts = nowIso();
    await db.run(
      `INSERT INTO profile (id, name, dob, height_cm, sex, language, report_calendar, training_score_bias,
         cardio_target_weekly, notify_time, notify_enabled, reduced_motion, created_local_date, created_at, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.name.trim(),
        p.dob,
        p.heightCm,
        p.sex,
        p.language,
        p.reportCalendar,
        p.trainingScoreBias ?? 0.5,
        p.cardioTargetWeekly ?? 300,
        p.notifyTime ?? '09:00',
        p.notifyEnabled === false ? 0 : 1,
        p.reducedMotion ? 1 : 0,
        p.createdLocalDate,
        ts,
        ts,
      ],
    );
    return (await this.get(db))!;
  },

  async update(db: DbExecutor, patch: ProfilePatch): Promise<Profile> {
    validateValues('profile', { height_cm: patch.heightCm, training_score_bias: patch.trainingScoreBias, cardio_target_weekly: patch.cardioTargetWeekly, dob: patch.dob, notify_time: patch.notifyTime });
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as Array<[keyof ProfilePatch, unknown]>;
    if (entries.length) {
      const sets = entries.map(([k]) => `${COLUMNS[k]} = ?`).join(', ');
      await db.run(`UPDATE profile SET ${sets}, updated_at = ? WHERE id = 1`, [...entries.map(([, v]) => toSql(v)), nowIso()]);
    }
    const p = await this.get(db);
    if (!p) throw new Error('No profile to update');
    return p;
  },
};

export const restingHrRepo = {
  /** Resting HR in effect on `date` (latest entry with effective_date ≤ date). */
  async effectiveAt(db: DbExecutor, date: LocalDate): Promise<number | null> {
    const rows = await db.query<{ bpm: number }>(
      'SELECT bpm FROM resting_hr WHERE effective_date <= ? ORDER BY effective_date DESC LIMIT 1',
      [date],
    );
    return rows[0]?.bpm ?? null;
  },

  async set(db: DbExecutor, effectiveDate: LocalDate, bpm: number): Promise<void> {
    validateValues('resting_hr', { bpm, effective_date: effectiveDate });
    const ts = nowIso();
    await db.run(
      `INSERT INTO resting_hr (effective_date, bpm, created_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(effective_date) DO UPDATE SET bpm = excluded.bpm, updated_at = excluded.updated_at`,
      [effectiveDate, bpm, ts, ts],
    );
  },

  async history(db: DbExecutor): Promise<Array<{ effectiveDate: LocalDate; bpm: number }>> {
    const rows = await db.query<{ effective_date: string; bpm: number }>('SELECT effective_date, bpm FROM resting_hr ORDER BY effective_date');
    return rows.map((r) => ({ effectiveDate: r.effective_date, bpm: r.bpm }));
  },
};
