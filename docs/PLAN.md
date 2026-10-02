# Fitness Tracker — Implementation Plan (rev 2, after review)

## Status at review time (2026-10-02)
Built and verified so far (see `src/`):
- `src/domain/*`: policy constants, calendar/periods (Gregorian + Jalali), e1RM, TRIMP (sex-specific coefficients), eligibility, strength, cardio load, Training Score, progression, number input. 87 unit tests.
- `src/db/*`: SQLite schema (migration 001), migration runner with per-migration transactions, FK assertion, sql.js adapter for tests, Capacitor adapter (explicit transactions; web store saves), repos for profile / resting HR / check-in. 13 DB tests on real SQLite.
- `src/app`, `src/features`: hash router, DB provider with recovery screen, profile store, onboarding, settings, check-in (unusual-value confirmation), home placeholder. Cyberpunk tokens in `src/theme/tokens.css` (inputs use a plain border: replaced elements can't carry the cut-corner pseudo-elements).
- `src/platform/notifications.ts`: 14-day dated schedule + separate monthly-report notice, reconciled on launch/resume/settings/check-in save. Not yet device-tested.
- Toolchain pinned in `COMPAT.md`; debug APK builds (Gradle 8.14, JDK 21). sql.js pinned to 1.11.0 to match jeep-sqlite's bundled glue.
- `npm test` (100 tests) and `npm run typecheck` pass; web preview exercised in EN and FA.

Not built yet: backup export/import, exercises/workouts/progression UI, reports lifecycle, trends/insights, 3D hero + 2D fallback, tutorial/help, release signing.

Open decisions: fonts (Rajdhani, Chakra Petch, Vazirmatn) are not yet bundled pending the user's go-ahead to download them.

**Reviewer focus requested:** (1) correctness and honesty of the scoring/eligibility design versus the code that exists; (2) data-integrity gaps in the schema and repos (exercise revisions, drafts, report fingerprinting); (3) the notification strategy's realism on Android; (4) the backup/import design; (5) anything in the remaining steps that will be expensive to change after the workout logger exists.

## Context
A private fitness tracker for the user and a few friends. Each friend runs the APK on their own Android phone, with no account and no server. It covers a daily lifestyle check-in, a workout logger with suggested adjustments, and a monthly strength/conditioning report. The home screen shows an interactive cyberpunk 3D body that reflects recent logged training, sleep and stress. The UI is English or Persian (RTL).

The project folder is empty, so this is a new build. Rev 2 incorporates an external design review: a TRIMP coefficient fix, bounded and honest scoring, data-integrity rules, report lifecycle, notification strategy, a pinned toolchain, and a revised build order.

### Product decisions (confirmed with the user)
| Area | Decision |
|---|---|
| Architecture | React + Capacitor APK with on-device SQLite. No Python, no server. |
| Users | One user per phone, no auth. |
| Calendar | Report calendar is chosen at onboarding, defaulting from language (fa → Jalali, en → Gregorian). It's stored separately from language. Changing it starts a new report series (with a warning); old reports keep their own calendar. |
| Monthly report | Shows **strength**, **cardio load** and **consistency** separately, plus an optional **"Training Score"** composite from the bias slider. The composite's rules are published in-app and it is marked non-comparable when its inputs change. No age adjustment. Strength targets are labelled "app targets", not norms. |
| Report access | A month's report becomes available from the 1st of the following month (not just that one day). Once generated, history is always viewable. No mid-month scores. |
| Eligibility | Weeks start Sat (Jalali) or Mon (Gregorian). A week counts if ≥4 of its days are in the month. **Only in-month dates count.** Each counted week needs ≥2 **distinct workout days**, otherwise scores are refused and only the consistency breakdown is shown. |
| Next session | "Repeat a past workout" creates a draft with **planned** values (shown visually distinct from actuals), with per-exercise adjustment suggestions. No program engine. |
| Exercise modes | Weighted (total load), dumbbell per-hand, bodyweight (+ optional added kg), assisted (assistance kg, lower = better), timed hold, cardio (duration + avg HR). |
| Library | Starts empty. Users add exercises as they go. |
| Check-in | Sleep last night and nap, both in 0.5 h steps; water in 0.25 L steps; weight in 0.1 kg; stress 1–10; intake 1–10 (anchored relative to normal). |
| Notifications | Local, "around" the user-set time (default 09:00). |
| Hero | Stylized holographic 3D in three.js (male/female) with a 2D fallback. No Blender. |
| Backup | Manual JSON export/import, with an optional password (AES-GCM). Android Auto Backup is left at its default: the user didn't block it, so the DB may also be copied to Google backup. This gets noted in the settings/about screen. |

## Stack (versions pinned at scaffold; recorded in `COMPAT.md`)
- Vite + **React 19** + TypeScript, react-router, Zustand (UI state only; **SQLite is the source of truth**)
- **@react-three/fiber 9** + drei + @react-three/postprocessing + three, picked as one peer-compatible set and pinned with exact versions (no `^`)
- Capacitor, on the current stable major. Each plugin is checked against that major before pinning: `@capacitor-community/sqlite` (jeep-sqlite on web), `@capacitor/local-notifications`, `@capacitor/filesystem`, `@capacitor/share`, `@capawesome/capacitor-file-picker`
- i18next, date-fns + date-fns-jalali, Recharts, Vitest. Vazirmatn font bundled locally (no runtime network).
- Toolchain check before the scaffold: JDK version required by that Capacitor/AGP (Android Studio's JBR; `java` is currently not on PATH), SDK platform/build-tools, and Gradle wrapper. Node 22 is present.

## Project layout
```
src/
  db/        schema.ts, migrations/NNN_*.ts, client.ts (FK pragma + assert), tx.ts, repos/*
  domain/    calendar.ts, periods.ts, e1rm.ts, trimp.ts, eligibility.ts, strength.ts, cardioLoad.ts,
             trainingScore.ts, report.ts, progression.ts, bodyState.ts, insights.ts, numberInput.ts,
             policy.ts (versioned constants)                          ← pure, unit-tested
  features/  onboarding checkin workouts exercises trends report hero settings backup
  hero/      Body3D.tsx, BodyMap2D.tsx (fallback), regionMap.ts, presets/{male,female}.ts, hologramMaterial.ts
  platform/  clock.ts (now + timeZone, injectable), notifications.ts, backup.ts, crypto.ts
  i18n/ en.json fa.json   theme/ tokens.css (from /ui-ux-suite)
```

## Data model (SQLite)
Rules that apply to every table:
- `PRAGMA foreign_keys=ON` on every connection, asserted at startup.
- CHECK constraints for ranges and enums; UNIQUE where noted.
- Stable TEXT UUID primary keys and integer `position` for ordering.
- `created_at`/`updated_at` columns on every row.
- Multi-row writes run in one transaction.

Tables:
- `profile` (1 row): name, dob, height_cm, sex `M|F`, language, report_calendar `gregorian|jalali`, training_score_bias (0–1, step 0.1), notify_time, reduced_motion, created_local_date
- `resting_hr` (effective_date, bpm). Effective-dated, so a change doesn't rewrite past load.
- `checkin` (local_date UNIQUE). Every field is nullable, so missing values stay missing:
  - sleep_h (last night)
  - nap_h (yesterday)
  - water_l (yesterday)
  - weight_kg (this morning)
  - stress (yesterday)
  - intake (yesterday, 1 = far less than normal, 5 = normal, 10 = far more)

  "Complete" means all six are filled. Hard limits apply only to impossible values; unusual values ask for confirmation (e.g. sleep > 14 h, weight Δ > 3 kg from last).
- `muscle`: 17 fixed keys with EN/FA names.
- `exercise`:
  - name, search_key (normalized), type `resistance|cardio`, tracking_mode `weighted|per_hand|bodyweight|assisted|hold|cardio`
  - equipment `barbell|dumbbell|machine|cable|bodyweight|other`, increment_kg (default from equipment), rep_min/rep_max (default 8/12)
  - benchmark `squat|bench|deadlift|ohp|null` (only allowed when equipment = barbell and mode = weighted), archived

  `exercise_muscle` (primary/secondary): resistance needs ≥1 primary; cardio is optional.
- `exercise_revision`: a snapshot of benchmark/muscles/mode whenever those change. Each workout entry references the revision used, so editing an exercise never reinterprets history.
- `workout`: status `draft|completed`, started_at (UTC), local_date, tz_name, source_workout_id (when it's a repeat), notes. Report membership is decided by **local_date**.
- `workout_exercise` (position, exercise_revision_id)
- `set_entry`:
  - position, set_type `warmup|working|drop|backoff`
  - planned_reps/planned_load/planned_seconds (nullable)
  - actual reps, load_kg (meaning depends on mode), seconds, rpe (6–10, step 0.5)
  - excluded_from_estimates
- `cardio_entry`: planned_duration, duration_min, avg_hr (nullable; **never copied from a past session**), hr_flag
- `report`:
  - calendar, period_key, period_start/end, state `insufficient|complete|stale`, calc_version
  - inputs_json (bias, benchmark set, resting HR used, standards), source_fingerprint, results_json, computed_at
  - `report_revision` keeps prior values when a recompute changes them
- Migrations run in order, versioned by `user_version`. Each runs in a transaction, and the DB file is copied before migrating. A failure rolls back and shows a recovery screen offering raw export.
- Drafts autosave on every set edit, and an in-progress draft is resumed on launch.

## Domain rules (`src/domain`, policy constants versioned in `policy.ts`)
**Estimated 1RM:**
- Uses working sets of barbell benchmark lifts that aren't excluded, with RPE ≥ 7 and reps + RIR ≤ 12, where RIR = 10 − RPE.
- e1RM = w·(1 + (reps + RIR)/30), except **a completed single at RPE 10 = actual weight**. That case is shown as "tested"; everything else is "estimated".
- The source set is always visible and can be excluded. The RPE input shows help text ("RPE 8 ≈ 2 more reps possible").

**Cardio load (Banister TRIMP):**
- HRmax = 208 − 0.7·age at session date (Tanaka, population estimate). HRrest is the effective value at session date.
- x = (HRavg − HRrest)/(HRmax − HRrest).
- **M: t·x·0.64·e^(1.92x). F: t·x·0.86·e^(1.67x).**
- Validate t > 0, HRmax > HRrest, and HRavg > HRrest.
- If HRavg > the estimated HRmax, keep the raw value, set `hr_flag`, compute with x capped at 1, and show the flag.
- Sessions without HR count toward consistency but have load "unavailable".
- Labelled "cardio load", never "fitness".

**Eligibility and consistency:**
- Periods come from `periods.ts` (calendar-aware, explicit boundaries persisted).
- Workout day = a distinct local_date with a completed workout containing ≥1 working set or cardio entry.
- Consistency is always shown ("3 of 4 weeks met 2+ days").
- A month whose period starts before `profile.created_local_date` is "insufficient: started mid-month".

**Strength:**
- Per benchmark lift: best e1RM, e1RM ÷ bodyweight, and lift index = min(100, 100·ratio/target).
  - Targets: M squat 2.0, bench 1.5, deadlift 2.5, OHP 1.0. F: 1.5, 1.0, 2.0, 0.7.
  - Labelled app targets.
- Bodyweight is the month's mean weigh-in:
  - ≥4 weigh-ins: normal confidence
  - 1–3: "low confidence"
  - 0: the most recent within the prior 30 days, also low confidence
  - none: ratio unavailable
- Strength index = mean of the lift indices. It needs ≥2 lifts, otherwise `insufficient_data` with reasons (**never 0**), and it carries a coverage value.
- Clamped to [0, 100].

**Cardio load index:** min(100, 100·mean weekly TRIMP / target). The target defaults to 300, explicitly labelled a product choice. It's editable in settings, and editing it marks reports stale.

**Training Score:**
- round(b·S + (1−b)·C).
- Computed only if every component with positive weight is available. Final value clamped to [0, 100].
- The component type is `{available, value, coverage} | {insufficient_data, reasons}`.

**Trends:**
- Per-lift e1RM lines are the primary chart.
- Training Score and Strength Index points are only connected when bias, benchmark set and calc_version match. Otherwise the line breaks with a "rules changed" marker.

**Report lifecycle:**
- On open (from the 1st onward), it computes any closed months not yet computed.
- For existing reports it compares `source_fingerprint`, a hash of the relevant row IDs and updated_at values plus inputs. A mismatch moves the report to `stale`; it is then recomputed, a revision is saved, and "revised on …" is shown.
- Import and settings changes affecting inputs (resting HR, targets, bias) trigger the same check.

**Progression** (resistance; uses the working sets of the last completed session of that exercise; first match wins):
1. Any working set has reps < rep_min: reduce load by max(1 increment, 5%), rounded **down** to the increment, floor 0.
2. All working sets reached rep_max and max RPE ≤ 8.5: +1 increment, reps reset to rep_min.
3. Max RPE ≤ 7: +1 increment, same reps.
4. Max RPE ≥ 9.5: repeat.
5. Otherwise: same load, +1 rep (≤ rep_max).

Mode adaptations:
- per_hand: increment per hand
- bodyweight: reps to rep_max, then +added kg
- assisted: *decrease* assistance by one increment
- hold: +5 s

Every suggestion shows a one-line reason and can be overridden. Cardio pre-fills planned duration only.

**Body state (hero):**
- Effective sets per muscle over trailing 7 days = Σ working sets × (primary 1, secondary 0.5) × e^(−days/3).
- Brightness = min(1, effective/10). This is a **fixed reference**, not relative to the busiest muscle.
- The sleep effect needs ≥4 of 7 nights logged and is driven by deficit vs 7 h plus night-to-night SD. The stress aura needs ≥4 entries. Below those thresholds, the effect is off and the HUD shows "not enough data".
- The UI copy says "recent logged training", not recovery or readiness. Numeric HUD next to the model.

**Insights:** descriptive comparisons only, aligned by date (e.g. stress on days after < 6 h vs ≥ 7 h sleep). Each shows n, needs ≥5 per group, and uses no causal wording.

**Number input (`numberInput.ts`):**
- Normalizes Persian/Arabic digits (۰–۹, ٠–٩) and the separators `٫ , ،` to canonical values.
- Exercise search normalizes ي/ی, ك/ک and ZWNJ/spaces. The original display name is kept.

## Tutorial and Help (added 2026-10-02)
**First-run tutorial:** shown once after onboarding (flag `profile.tutorial_seen`, added to migration 001 since nothing has shipped), replayable from Settings. Five short cards with Next/Back/Skip, each tied to a real screen:
1. Check-in: what each field means and its observation period (last night / this morning / yesterday); missing values stay missing.
2. Workouts: exercises are yours to add; tracking modes; the RPE scale ("RPE 8 ≈ 2 reps left") and why it matters for estimates.
3. Suggestions: "repeat a workout" pre-fills planned values; the five rules in plain words; always overridable.
4. Monthly report: opens from the 1st; the "2 workout days in every counted week" rule; strength / cardio load / consistency are separate; the Training Score is a product choice with a bias you set.
5. Body model: glow = recent logged training (not recovery), sleep/stress effects need ≥4 of 7 days; where the numbers behind it are.

**Help page** (`/help`, EN/FA, reached from Settings → "Help & how it works" and a `?` button in each screen header; not a 7th tab): the same five topics expanded, plus a **Formulas** section (e1RM, TRIMP with both coefficient sets, HRmax estimate, strength targets table labelled "app targets", eligibility and week rules, progression rules, body-state decay), a glossary (RPE, RIR, TRIMP, e1RM, consistency), **Data & privacy** (on-device storage, Android auto-backup note, export/encrypted export, what import does), and the policy/calc version so users can see which rules a report used. Content lives in i18n JSON so it's translatable; the Formulas section reads constants from `policy.ts` so it can't drift from the code.

## Platform behavior
**Notifications:**
- Dated one-shot local notifications for the next 14 days, inexact ("around 09:00").
- Separate ID ranges for the daily check-in and the monthly report (the report notice falls on the calendar-correct 1st). Completing a check-in cancels only that day's check-in reminder.
- Reconciled on launch, resume, settings change, import and check-in save. The day-14 reminder text asks the user to open the app to keep reminders going.
- Requests POST_NOTIFICATIONS on Android 13+. If denied, an in-app banner explains how to enable it.
- Verify reboot and clock-change behavior on a device.

**Backup:**
- Export writes a versioned JSON envelope, saved to Documents and optionally shared.
- With a password: PBKDF2-SHA256 (high iteration count) feeds AES-GCM (WebCrypto), stored as an envelope `{format, version, kdf, salt, iv, ciphertext}`. The UI warns that a forgotten password means the backup is unrecoverable.
- Import:
  1. Size cap.
  2. Decrypt.
  3. Validate the whole file (version, types, ranges, IDs, references, cross-field rules).
  4. Stage into temporary tables.
  5. Auto-export the current DB to a pre-import file.
  6. Swap in a single transaction.

  A failure leaves the existing DB untouched. Older export versions are upgraded via the same migrations.

**3D performance and accessibility:**
- Capped DPR (≤1.5), `frameloop="demand"` when idle, paused when off-screen or the app is backgrounded, and adaptive quality via PerformanceMonitor.
- Falls back automatically to the 2D front/back `BodyMap2D` (same region keys) when WebGL fails or the frame time stays above 33 ms.
- No flashes above 3/s. Glitch and pulse are low-amplitude, and both are disabled by the reduced-motion setting or the OS preference.
- `regionMap.ts` maps muscle key → renderables (L/R meshes, or a vertex-attribute region index for a future skinned GLB), with coordinate conventions documented. A validation test asserts that all 17 keys resolve.

**RTL:** the app is mirrored in Persian. Charts keep a chronological left-to-right time axis inside a `dir="ltr"` wrapper, with Persian digits and labels.

**Build and release (Windows):**
- `vite build` → `webDir: dist` → `npx cap sync android` → `.\android\gradlew.bat -p android assembleDebug`.
- For release, generate a keystore once and store it **outside the repo** (backed up). Builds are signed with assembleRelease, and versionCode increments every release.

## Build order
1. **Domain first:** `policy.ts`, periods/calendar, e1RM, TRIMP, eligibility, strength, cardio load, training score, progression, number input, all with Vitest fixtures.
2. **Minimal Android slice:** scaffold with the pinned matrix, SQLite plus migrations plus FK assertion, offline startup in airplane mode, onboarding/profile. Also early **spikes**: a 14-day notification schedule on a device, and a bare R3F body on a weak phone to measure frame time.
3. Check-in (with notifications), plus **backup export/import**, so data is safe before real logging starts.
4. Exercise creation (modes, revisions), workout logger with draft autosave, repeat-a-workout with progression suggestions, history.
5. Reports: lifecycle, gating, revisions, report notification.
6. Trends and insights.
7. Hero: full 3D plus 2D fallback, body state.
8. `/ui-ux-suite`: cyberpunk tokens (applied from step 2 onward) and a final UX audit with fixes.
9. Release: signed APK, upgrade-in-place test.

## Verification
| Check | How |
|---|---|
| TRIMP correct for both sexes | Hand-calculated fixtures for both M and F coefficient sets, including HR > estimated max (flag) and invalid inputs |
| Scores bounded | Property test: random valid inputs (max components, any bias) always give a finite score in [0, 100] |
| Missing ≠ zero | <2 lifts, no weigh-ins, no-HR cardio → `insufficient_data` with reasons; composite withheld |
| Comparability | Change bias or benchmark set → trend line breaks with a marker |
| Progression | Low RPE + missed reps → rule 1 wins; 20 kg −5% with 2.5 increment → 17.5; assisted decreases; 10 kg dumbbell per-hand increment |
| Period edges | Month ending Thursday (Gregorian) and mid-week Jalali month end; 29/30/31-day months; Esfand leap year; onboarding mid-month; calendar switch → new series |
| Report lifecycle | Edit a past workout or import a backup after a report exists → stale → revised value + revision row |
| Data safety | Kill the app mid-workout → draft restored; forced migration failure → DB intact; malformed/truncated/wrong-password import → existing data unchanged |
| Notifications (device) | Permission denied, check-in completed before the reminder, reboot, manual clock change, 1st-of-month notice not cancelled by the check-in |
| Offline | Fresh install in airplane mode: fonts, 3D and every screen work |
| Persian | ۸۲٫۵ is stored as 82.5; mixed EN/FA exercise names; RTL screens; chart order; Sat-start weeks |
| Performance (device) | Frame time on the weakest friend's phone; auto-quality and 2D fallback trigger; reduced motion disables effects |
| Release | Install the signed v1 with real data → install v2 over it → data intact |

Commands: `npx vitest`, `npm run dev` (browser preview with a dev seed script and clock override), `npm run build && npx cap sync android && .\android\gradlew.bat -p android assembleDebug`.
