import { MUSCLE_KEYS } from '@/domain/types';
import type { Migration } from '../types';

const muscleList = MUSCLE_KEYS.map((k) => `'${k}'`).join(',');

/**
 * Full initial schema. Every row carries created_at/updated_at (ISO UTC).
 * Dates that mean "a day" are TEXT `YYYY-MM-DD` local calendar dates.
 * CHECK constraints reject impossible values; "unusual" values are confirmed in the UI instead.
 */
export const initial: Migration = {
  version: 1,
  name: 'initial',
  async up(db) {
    await db.execute(`
      CREATE TABLE profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        name TEXT NOT NULL,
        dob TEXT NOT NULL,
        height_cm REAL NOT NULL CHECK (height_cm BETWEEN 100 AND 250),
        sex TEXT NOT NULL CHECK (sex IN ('M','F')),
        language TEXT NOT NULL CHECK (language IN ('en','fa')),
        report_calendar TEXT NOT NULL CHECK (report_calendar IN ('gregorian','jalali')),
        training_score_bias REAL NOT NULL DEFAULT 0.5 CHECK (training_score_bias BETWEEN 0 AND 1),
        cardio_target_weekly REAL NOT NULL DEFAULT 300 CHECK (cardio_target_weekly > 0),
        notify_time TEXT NOT NULL DEFAULT '09:00' CHECK (notify_time GLOB '[01][0-9]:[0-5][0-9]' OR notify_time GLOB '2[0-3]:[0-5][0-9]'),
        notify_enabled INTEGER NOT NULL DEFAULT 1 CHECK (notify_enabled IN (0,1)),
        reduced_motion INTEGER NOT NULL DEFAULT 0 CHECK (reduced_motion IN (0,1)),
        tutorial_seen INTEGER NOT NULL DEFAULT 0 CHECK (tutorial_seen IN (0,1)),
        created_local_date TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE resting_hr (
        effective_date TEXT PRIMARY KEY,
        bpm INTEGER NOT NULL CHECK (bpm BETWEEN 25 AND 150),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE checkin (
        local_date TEXT PRIMARY KEY,
        sleep_h REAL CHECK (sleep_h IS NULL OR sleep_h BETWEEN 0 AND 24),
        nap_h REAL CHECK (nap_h IS NULL OR nap_h BETWEEN 0 AND 12),
        water_l REAL CHECK (water_l IS NULL OR water_l BETWEEN 0 AND 15),
        weight_kg REAL CHECK (weight_kg IS NULL OR weight_kg BETWEEN 20 AND 400),
        stress INTEGER CHECK (stress IS NULL OR stress BETWEEN 1 AND 10),
        intake INTEGER CHECK (intake IS NULL OR intake BETWEEN 1 AND 10),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE exercise (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        search_key TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL CHECK (type IN ('resistance','cardio')),
        tracking_mode TEXT NOT NULL CHECK (tracking_mode IN ('weighted','per_hand','bodyweight','assisted','hold','cardio')),
        equipment TEXT NOT NULL CHECK (equipment IN ('barbell','dumbbell','machine','cable','bodyweight','other')),
        increment_kg REAL NOT NULL CHECK (increment_kg >= 0),
        rep_min INTEGER NOT NULL CHECK (rep_min >= 1),
        rep_max INTEGER NOT NULL CHECK (rep_max >= rep_min),
        benchmark TEXT CHECK (benchmark IS NULL OR benchmark IN ('squat','bench','deadlift','ohp')),
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (benchmark IS NULL OR (equipment = 'barbell' AND tracking_mode = 'weighted')),
        CHECK ((type = 'cardio') = (tracking_mode = 'cardio'))
      );

      CREATE TABLE exercise_muscle (
        exercise_id TEXT NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
        muscle TEXT NOT NULL CHECK (muscle IN (${muscleList})),
        role TEXT NOT NULL CHECK (role IN ('primary','secondary')),
        PRIMARY KEY (exercise_id, muscle)
      );

      -- Snapshot of the attributes that change how history is interpreted.
      -- The current revision is the highest "revision" number for the exercise.
      CREATE TABLE exercise_revision (
        id TEXT PRIMARY KEY,
        exercise_id TEXT NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL,
        type TEXT NOT NULL,
        tracking_mode TEXT NOT NULL,
        equipment TEXT NOT NULL,
        benchmark TEXT,
        muscles_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (exercise_id, revision),
        UNIQUE (exercise_id, id)
      );

      CREATE TABLE workout (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL CHECK (status IN ('draft','completed')),
        started_at TEXT NOT NULL,
        completed_at TEXT,
        local_date TEXT NOT NULL,
        tz_name TEXT NOT NULL,
        source_workout_id TEXT REFERENCES workout(id) ON DELETE SET NULL,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK ((status = 'completed') = (completed_at IS NOT NULL))
      );
      CREATE INDEX workout_local_date ON workout(local_date);
      CREATE INDEX workout_status ON workout(status);

      -- (exercise_id, exercise_revision_id) is a composite FK, so an entry can
      -- never pair exercise A with a revision that belongs to exercise B.
      CREATE TABLE workout_exercise (
        id TEXT PRIMARY KEY,
        workout_id TEXT NOT NULL REFERENCES workout(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        exercise_id TEXT NOT NULL REFERENCES exercise(id),
        exercise_revision_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workout_id, position),
        FOREIGN KEY (exercise_id, exercise_revision_id) REFERENCES exercise_revision(exercise_id, id)
      );
      CREATE INDEX workout_exercise_exercise ON workout_exercise(exercise_id);

      CREATE TABLE set_entry (
        id TEXT PRIMARY KEY,
        workout_exercise_id TEXT NOT NULL REFERENCES workout_exercise(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        set_type TEXT NOT NULL DEFAULT 'working' CHECK (set_type IN ('warmup','working','drop','backoff')),
        planned_reps INTEGER CHECK (planned_reps IS NULL OR planned_reps >= 0),
        planned_load_kg REAL CHECK (planned_load_kg IS NULL OR planned_load_kg >= 0),
        planned_seconds INTEGER CHECK (planned_seconds IS NULL OR planned_seconds >= 0),
        reps INTEGER CHECK (reps IS NULL OR reps >= 0),
        load_kg REAL CHECK (load_kg IS NULL OR load_kg >= 0),
        seconds INTEGER CHECK (seconds IS NULL OR seconds >= 0),
        rpe REAL CHECK (rpe IS NULL OR (rpe BETWEEN 6 AND 10 AND rpe * 2 = CAST(rpe * 2 AS INTEGER))),
        excluded_from_estimates INTEGER NOT NULL DEFAULT 0 CHECK (excluded_from_estimates IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workout_exercise_id, position)
      );

      CREATE TABLE cardio_entry (
        id TEXT PRIMARY KEY,
        workout_exercise_id TEXT NOT NULL UNIQUE REFERENCES workout_exercise(id) ON DELETE CASCADE,
        planned_duration_min REAL CHECK (planned_duration_min IS NULL OR planned_duration_min > 0),
        duration_min REAL CHECK (duration_min IS NULL OR duration_min > 0),
        avg_hr INTEGER CHECK (avg_hr IS NULL OR avg_hr BETWEEN 30 AND 250),
        hr_flag INTEGER NOT NULL DEFAULT 0 CHECK (hr_flag IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- One series per stretch of time under one report calendar. Switching the
      -- calendar closes the current series (end_date = yesterday) and opens a new one.
      CREATE TABLE report_series (
        id TEXT PRIMARY KEY,
        calendar TEXT NOT NULL CHECK (calendar IN ('gregorian','jalali')),
        start_date TEXT NOT NULL,
        end_date TEXT,
        created_at TEXT NOT NULL,
        CHECK (end_date IS NULL OR end_date >= start_date)
      );

      CREATE TABLE report (
        id TEXT PRIMARY KEY,
        series_id TEXT NOT NULL REFERENCES report_series(id) ON DELETE CASCADE,
        calendar TEXT NOT NULL CHECK (calendar IN ('gregorian','jalali')),
        period_key TEXT NOT NULL,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('insufficient','complete','stale')),
        calc_version INTEGER NOT NULL,
        rules_key TEXT NOT NULL,
        inputs_json TEXT NOT NULL,
        source_fingerprint TEXT NOT NULL,
        results_json TEXT NOT NULL,
        computed_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (series_id, period_key)
      );

      CREATE TABLE report_revision (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL REFERENCES report(id) ON DELETE CASCADE,
        calc_version INTEGER NOT NULL,
        rules_key TEXT NOT NULL,
        inputs_json TEXT NOT NULL,
        source_fingerprint TEXT NOT NULL,
        results_json TEXT NOT NULL,
        computed_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  },
};
