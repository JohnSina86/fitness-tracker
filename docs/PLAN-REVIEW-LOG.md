# Plan review log (claudex-loop)

Append-only. Diagnostics stay outside the checkout.

## Setup — 2026-10-02
- Host / planner: Claude Code (current session, Fable 5.1 selected in host UI)
- Plan reviewer: Codex CLI 0.154.0 (`codex` on PATH), model per CLI config unless noted
- Builder: Claude (host). Final inspector: fresh Codex session.
- Plan: `docs/PLAN.md` (copy of the approved plan in `~/.claude/plans/`, plus a status section)
- Mode: `review` (plan already settled with the user). Rounds: max 5. Inspect: on. Fix rounds: max 2. Inspection rounds: max 2.
- Authorization: user approved the plan and asked for the app to be built; user asked to bring `/claudex-loop` in now. No commit/push authorization has been given.
- Research depth: none requested.

## Round 1 — 2026-10-02
- Runner result: `scratchpad/claudex/review-1/claudex-812revj7/result.json` (outside checkout). Codex session `01a0fa2b-ca92-7002-b903-b4c2623beb2b`, CLI 0.154.0, model: CLI default (observed model not reported), 299 s.
- Plan SHA256 reviewed: `068c2d2c5f6d5ca12038b932ee2b0488d55b9a8d8f2176ff503e2c61c923a055`
- Verdict: **REVISE**. 13 findings (1 high, 11 medium, 1 low).

### Dispositions (host)
| ID | Sev | Disposition | Action |
|---|---|---|---|
| R01 | high | Accept | FIFO connection lock + transaction-bound executor in both adapters (`src/db/lock.ts`, `sqljs.ts`, `capacitor.ts`); test "independent write cannot join an in-flight transaction". |
| R02 | med | Accept | `exercise_revision UNIQUE(exercise_id, id)`; `workout_exercise` composite FK; `exercise.current_revision_id` removed (current = max revision). Test added. |
| R03 | med | Accept (plan) | Performed-entry predicate defined in plan; to be implemented as `domain/performed.ts` with the workout logger; completion and import enforce it. |
| R04 | med | Accept | `report_series` table + `seriesRepo.switchCalendar` (atomic close/open); onboarding opens the first series; `report.series_id` + UNIQUE(series_id, period_key). |
| R05 | med | Accept | `beforeMigrate` wired in `DbProvider` (raw dump via `Db.exportRaw` when from>0); recovery screen states applied versions and offers raw export; `DbError.info`. |
| R06 | med | Accept (plan) | Fingerprint = hash of canonical source content; imported reports marked `stale`. |
| R07 | med | Accept (plan) | `rules_key` column covering calc_version, bias, cardio target, strength targets, benchmark set; settings changes don't rewrite history; explicit "recompute all" action. |
| R08 | med | Accept | Zero-rep/zero-second attempts count as failures in `progression.ts`; test added. |
| R09 | med | Accept | `isExactNotification: false` on every scheduled notification. |
| R10 | med | Accept | `nextReportNoticeDate`: this month's 1st if still ahead; unit tests. |
| R11 | med | Accept | Serialized reconcile with generation counter; date-stable IDs; cancel-by-today's-ID. |
| R12 | med | Accept | Check-in loads bound to their date (`loadedDate`, sequence guard); Save disabled until loaded date matches; save uses the loaded date. |
| R13 | low | Accept | Settings shows permission state, refreshed on resume, with the denial explanation. |

Rejected: none. Next: round 2 with `--resume` and this disposition table as feedback.

## Round 2 — 2026-10-02
- Runner result: `scratchpad/claudex/review-2/claudex-aa9ktrro/result.json`. Resumed session `01a0fa2b-…`, CLI 0.154.0, model: CLI default, 189 s.
- Plan SHA256 reviewed: `2337400652d578ef1c55ee6462e6bbc7638d0803719eec18403841cdc6a1df10`
- Verdict: **REVISE**. R01, R02, R04, R05, R08, R10, R13 confirmed addressed; R03/R06/R07 accepted as design. 6 findings remain/new.

### Dispositions (host)
| ID | Sev | Disposition | Action |
|---|---|---|---|
| R09 | med | Accept (my fix was wrong) | `isExactNotification: false` moved to the top level of each notification object (plugin reads it there; typed on `LocalNotificationSchema` since 8.3.0). |
| R11 | med | Accept | `onCheckinSaved` is now always a full reconcile; no partial-cancel path can supersede a pending rebuild. |
| R12 | med | Accept | Save captures the load sequence number at start and ignores its completion if the sequence moved (date change / reload); status only flips from `saving`. |
| R14 | med | Accept | `CapacitorDb.exportRaw` reads `PRAGMA user_version` inside the lock and records it as `userVersion` (same field as the sql.js dump); the plugin's own version field is not trusted. |
| R15 | med | Accept | PLAN.md lifecycle section rewritten: canonical-content fingerprint, recompute under the report's retained rules, import marks reports stale unconditionally, settings never recompute (explicit action only); cardio-target line fixed. |
| R16 | med | Accept | `switchCalendar`: refuses a switch dated before the open series (`SeriesError('backdated_switch')`, shown in Settings); same-day replacement only when the series has no reports, otherwise a one-day closed series is kept. Tests added. |

Rejected: none. Next: round 3 with `--resume`.

## Round 3 — 2026-10-02
- Runner result: `scratchpad/claudex/review-3/claudex-z4lhvuo0/result.json`. Resumed session, CLI 0.154.0, model: CLI default, 194 s.
- Plan SHA256 reviewed: `369f327e49b623a455b9bdd7b76445e1ffac3d2d412c06a0c2bd4a9fe1f3b35b`
- Verdict: **REVISE**. All six round-2 fixes confirmed present. One new finding.

### Dispositions (host)
| ID | Sev | Disposition | Action |
|---|---|---|---|
| R17 | med | Accept | Reconciliation is now selective: `src/platform/notificationPlan.ts` (pure, tested) keeps pending notifications that are still desired, keeps overdue-but-pending ones the rules still want (today's reminder while incomplete; the current period's report notice), re-schedules in place only when the time changed, and cancels only obsolete ids. Regression test "an overdue, undelivered report notice is kept when a reconcile runs after its time (R17)". Plan text updated. |

Rejected: none. Next: round 4 with `--resume`.

## Round 4 — 2026-10-02
- Runner result: `scratchpad/claudex/review-4/claudex-_xykfmsf/result.json`. Resumed session, CLI 0.154.0, model: CLI default, 82 s.
- Plan SHA256 reviewed: `d9c8d392bce1ef4aff9e9e00f9b1600375419ee6c9dd54c62b22a4780188221a`
- Verdict: **REVISE**. R17 confirmed fixed; two regressions introduced by the selective planner.

### Dispositions (host)
| ID | Sev | Disposition | Action |
|---|---|---|---|
| R18 | med | Accept | Overdue preservation now requires the pending alarm's time to have actually passed (`p.at <= now`); a future-but-obsolete alarm (today's 20:00 after the time moved to 09:00) is cancelled. Tests for both reminder types. |
| R19 | low | Accept | A content signature (`language|copyVersion`) is stored in each notification's `extra.sig` and compared by the planner: future alarms with a different signature are re-scheduled in place; overdue ones are kept as-is (never re-worded or replayed). Test for a language change. |

Rejected: none. Next: round 5 (last allowed) with `--resume`.

## Round 5 (last in budget) — 2026-10-02
- Runner result: `scratchpad/claudex/review-5/claudex-_a5fadvi/result.json`. Resumed session, CLI 0.154.0, model: CLI default, 65 s.
- Plan SHA256 reviewed: `ffd9660f885186a566e89d6f496d507aa022a22a0e0fec601dab524988a898f4`
- Verdict: **REVISE**. R18/R19 confirmed fixed; one remaining finding.

### Disposition (host)
| ID | Sev | Disposition | Action |
|---|---|---|---|
| R20 | med | Accept | Overdue preservation now runs before the desired-id branch in `planReconcile`; a still-wanted overdue alarm is kept and excluded from scheduling even when the new time makes its id desired again. Test "moving the time from 09:00 to 20:00 after 09:00 preserves the overdue alarms instead of replaying them (R20)". |

**Budget exhausted (5/5 rounds).** Findings trajectory: 13 → 6 → 1 → 2 → 1, the last three rounds confined to `src/platform/notificationPlan.ts`. No APPROVED verdict was obtained; the plan is therefore **not independently approved**. Host position: all findings accepted and fixed; remaining risk is confined to the notification planner, which is pure and unit-tested, and will be exercised on a device. Decision on a further round, or proceeding under an explicit override, rests with the user.

**Budget change — 2026-10-02:** user raised MAX_ROUNDS from 5 to 10 after round 5. Continuing with round 6 (resume).

## Round 6 — 2026-10-02
- Runner result: `scratchpad/claudex/review-6/claudex-dnseb_kc/result.json`. Resumed session, CLI 0.154.0, model: CLI default, 61 s.
- Plan SHA256 reviewed: `ffd9660f885186a566e89d6f496d507aa022a22a0e0fec601dab524988a898f4`
- Verdict: **APPROVED**. "R20 is resolved. No material unresolved defects were found in this follow-up review."
- Reviewer limitations carried forward: static review only; Android delivery/reboot/clock-change behaviour unverified on a device; unimplemented features (backup/import, workouts, reports, trends, hero, tutorial/help) were assessed as designs.
- Approval is bound to the plan hash above. Any further plan change requires a new review.

## Build phase
- Builder: Claude (host). Pre-build commit: see git log ("Review fixes" milestone on top of 8e28351).
- Final inspection: fresh Codex `inspect` session after the build, with the pre-build commit and builder identity.

## Inspection 1 — 2026-10-02 (fresh Codex session, builder = Claude)
- Runner result: `scratchpad/claudex/inspect-1/claudex-gqxla0l1/result.json`. Fresh session `01a0fa72-a690-7653-b29c-57094e648dba`, CLI 0.154.0, model: CLI default (not reported by the CLI), 389 s.
- Base (pre-build) commit `e7edf76`; inspected snapshot `190fb9c` (plan SHA256 verified by the inspector, 53 manifest file hashes matched).
- Verdict: **REVISE** — "Material defects remain in backup restoration, report integrity, eligibility enforcement, workout persistence, and platform behavior." 22 findings (4 high, 17 medium, 1 low).
- Inspector limitations: static review only; test counts and builds not independently run; device delivery, clock change, visual layout, zoom, accessibility interaction and graphics performance unverified.

### Dispositions (host)
| ID | Sev | Disposition | Action |
|---|---|---|---|
| R01 | high | Accept | `importAll` inserts workouts with `source_workout_id = NULL` and links them afterwards (export orders by id; a repeat can sort before its source). Test: repeated workout exported with the child first, imported into a fresh DB. |
| R02 | high | Accept | Column specs gained `date` (real `YYYY-MM-DD`), `json` (`muscles_json` must be `[muscle, role][]` over the 17 keys; report `inputs_json`/`results_json` must be objects), enums on `exercise_revision`, `step` for RPE. Every table must be present; `profile` must have exactly one row. Unusable retained rules are handled in the lifecycle (R07). Tests. |
| R03 | medium | Accept | Import's cross-row check resolves each entry's revision and applies `isPerformedSet` / `isPerformedCardio`; a set row on a cardio entry or a cardio row on a lift entry is rejected. Tests. |
| R04 | high | Accept | New `src/db/lifecycle.ts` exports one `dataLock`; `ensureReports`, `recomputeAllUnderCurrentRules` and `performImport` all run under it, so a report run and an import cannot interleave. Test: a report run started while an import holds the lock does not finish until it is released. |
| R05 | high | Accept | `computeReport` now withholds strength and cardio components and per-lift indices (`index: null`) when the month is not eligible; raw e1RM, ratios, sessions and consistency stay. Trends reads the component status, so it follows. Test. |
| R06 | medium | Accept | Trends loads reports through `ensureReports` (missing → computed, stale/edited → recomputed) and drops anything still `stale`. |
| R07 | medium | Accept | `strengthComponent` takes `targets` explicitly and the report passes the retained ones. A stored report whose retained rules are unusable or carry a different `calcVersion` is recomputed under current rules (new rules key → visible comparability break) instead of old numbers under an old label. Tests. |
| R08 | medium | Accept | One ranking (`isBetterEstimate` in `e1rm.ts`: tested beats estimated, then higher value) used by `bestOneRm`, `strengthComponent` and Trends. Kept the user's "tested single is ground truth" decision; flagged to the user that it can hide a later, higher estimate. Test. |
| R09 | medium | Accept | `repeat` takes exercise structure and set counts from the chosen workout but plans from `lastSession` (the latest completed session, the same one the logger's suggestion uses). Test with a later failed session. |
| R10 | medium | Accept | `lastSession` joins the revision, returns `mode`, and keeps only performed sets; callers skip the suggestion when the mode differs. Test. |
| R11 | medium | Accept | `SetAutosave` manages pending set writes centrally: merged per set, flushed before Finish, folded into "use plan", cancelled on set/entry removal, flushed detached on unmount, failures shown in the error line. |
| R12 | medium | Accept | `assertCompletedInvariant` runs at the end of `removeSet`, `removeEntry`, `updateSet` and `setCardio`; a completed workout that would lose its last performed entry throws `nothing_performed` and the transaction rolls back. Test. |
| R13 | medium | Accept | Repositories validate values with the same column specs as the backup validator (`checkValue`/`columnSpec` exported from `schema.ts`); `WorkoutError('invalid_value')`. `NumInput` has an `integer` mode, marks disallowed values `aria-invalid` and never sends them. Tests. |
| R14 | medium | Accept | Each lift estimate carries its source set (workout, set id, date, load × reps @ RPE); the report shows it with a link to the workout; the set row of a benchmark lift has an "est ✓ / est ✕" toggle writing `excluded_from_estimates` (fingerprint change → recompute on next open). Test. |
| R15 | medium | Accept | `CardioEditor` computes `hrFlag` from Tanaka HRmax at the workout date and shows a note; the report shows the flagged-session count. |
| R16 | medium | Accept | `relevantRestingHrRows`: the row in effect at period start plus rows effective inside the period; a later update no longer revises past months. Tests. |
| R17 | medium | Accept | Password used exactly as typed (no trim); the encrypted/plaintext notice derives from the same value. |
| R18 | medium | Accept | Confirmed in drei source (`api.fallback = true` stops sampling): the first `onFallback` now hands over to 2D. |
| R19 | medium | Accept | Home combines the app setting with `prefers-reduced-motion` in JS; an `active` prop (IntersectionObserver + `visibilitychange`) sets `frameloop="never"` and stops auto-rotation while off screen or hidden. |
| R20 | medium | Accept as documented limitation | Confirmed in the pinned plugin: `isTriggered()` = time elapsed, `getPending` excludes triggered one-shots, and the reboot receiver skips them, so a reminder whose time passes while the phone is off is lost; the app has no process to catch it up. Policy made explicit in the Settings hint (EN/FA) and in the device checklist (row 7). A native patch of the plugin is out of scope for this build. |
| R21 | medium | Accept | `rollingMeanByDate` averages over a 7-calendar-day window (weekly check-ins no longer share a window). Tests. |
| R22 | low | Accept | Help section links are buttons calling `scrollIntoView`; no bare hash navigation under the hash router. |
| R23 | user | Accept (user-reported, 2026-10-02: "the 3D assets look alien") | Screenshot confirmed detached translucent ellipsoids with no silhouette. The frame is now a connected figure of capsules (head, neck, torso, pelvis, shoulders, arms, hands, thighs, shins, feet) drawn as a depth-writing dark shell under a faint wireframe, so far-side regions are occluded and the body has a silhouette; untrained regions are faint outlines (shader rim 0.22 → glow 1.0). 2D map unchanged (it projects the same parts). To be confirmed by the user against the new screenshot. |

Rejected: none. Proof after fixes: `npx vitest run` → 185 passed (was 170); `npx tsc --noEmit -p tsconfig.json` clean. Next: Inspection 2 (fresh session, same base `e7edf76`), the last in the inspection budget.

## Inspection 2 (last in budget) — 2026-10-02 (fresh Codex session, builder = Claude)
- Runner result: `scratchpad/claudex/inspect-2/claudex-7k3fx2sb/result.json`. Fresh session `01a0fa8e-7896-7b12-93a8-ec757c3d0809`, CLI 0.154.0, model: CLI default, 543 s.
- Base `e7edf76`; inspected snapshot `ff74c40` (plan SHA256 verified, 59 manifest hashes matched).
- Verdict: **REVISE** — 16 findings (2 high, 12 medium, 2 low). Inspector limitations as in inspection 1 (static only; device, visual, Persian interaction, 200 % zoom unverified).

### Dispositions (host) — fix round 2 of 2
| ID | Sev | Disposition | Action |
|---|---|---|---|
| I2-01 | high | Accept | `usableRules`: retained rules are trusted only when complete and in range (bias 0–1, cardio target ≥ 1, all four strength targets positive); otherwise today's rules replace them. Test. |
| I2-02 | high | Accept | Reports are returned only for the (series, closed period) inventory and never while `stale`; `recomputeAllUnderCurrentRules` iterates the inventory, not stored rows. A hand-edited mid-month or foreign-key report is stored but never rendered. Test. |
| I2-03 | medium | Accept | `ensureReports(db, today)` reads the profile inside the lock; `dataGeneration` (bumped by import) invalidates a cached in-flight promise. Callers updated. Test. |
| I2-04 | medium | Accept | `SetAutosave.commit` keeps a failed patch pending and rethrows; `flush` throws the first failure; Finish aborts on it. `NumInput` enforces the column ranges (load/reps 10 000, seconds 100 000, HR 30–250). |
| I2-05 | medium | Accept | `exerciseChecks` at import: cardio type ⇔ cardio mode, benchmark only on barbell weighted, primary muscle on resistance, rep_min ≤ rep_max, ≥ 1 revision per exercise, latest revision matching the exercise. Tests. |
| I2-06 | medium | Accept | `exerciseRepo.validate` checks increment/rep range against the backup column specs (`invalid_value`); form fields capped at 1000. Test. |
| I2-07 | medium | Accept | `saveUserText`: request the Filesystem public-storage permission, write to Documents when granted, else to the cache with a "tap Share now" notice (EN/FA). |
| I2-08 | medium | Accept | Picker runs with `readData: false`; size checked from metadata before any read (unknown size refused), then `Filesystem.readFile` on the content URI; length re-checked after reading. |
| I2-09 | medium | Accept | The pre-import copy is saved as an ordinary user-visible export (`fitness-tracker-pre-import-*.json`, Documents or cache) and the screen says where it went before leaving; Import can pick it to undo. |
| I2-10 | medium | Accept | Trends aggregates per day with `isBetterEstimate` (kind retained), same as the monthly report. |
| I2-11 | medium | Accept | `suggestNext` keeps the actual previous load for repeat / rep-only rules; snapping applies only to load changes. Test. |
| I2-12 | medium | Accept | `listCompleted` takes a (local_date, started_at) cursor; History has "Show older workouts". Test with two workouts on one day. |
| I2-13 | medium | Accept | Confirmed in drei: `flipped` increments on good batches too (this is why the preview fell back on an idle machine). Replaced by `FrameBudget`: mean frame time per rendered second, 20 consecutive seconds over 33 ms → 2D, reset by any good second, idle gaps ignored. PerformanceMonitor kept for quality only. |
| I2-14 | medium | Accept | Probe `webgl2` only (three r186 requires it); `HeroErrorBoundary` and a `webglcontextlost` listener hand over to 2D; the toggle remounts the boundary as a controlled retry. |
| I2-15 | low | Accept | `exportedAt` is required by validation. Test. |
| I2-16 | low | Accept | The cardio note renders the report's retained weekly target and says it may differ from today's setting (EN/FA). |

Rejected: none. Proof after fixes: `npx vitest run` → 189 passed; `npx tsc --noEmit -p tsconfig.json` clean. **Inspection budget exhausted (2/2); fix budget exhausted (2/2).** The round-2 edits are therefore uninspected; a third inspection needs the user's authorisation.

### R23 follow-up — 2026-10-02
The user rejected the capsule figure too ("this is not it") and asked for a prompt to generate a real asset with GPT, leveraging Blender. Codex produced `tools/build_body.py` (Blender 5.x, Vector-inspired mannequin) and the two models; both now live in `public/models/{male,female}.glb` (≈2 MB each, 25.1 k / 25.7 k triangles, 33 named meshes, Y-up, 1.75 m / 1.65 m, verified by `src/hero/glbContract.test.ts` from the GLB JSON chunk and by headless Blender renders). The hero loads the model with drei's `useGLTF`, maps mesh names to muscle keys (`src/hero/glbContract.ts`), applies the hologram materials per region and the occluding shell to `body_shell`; the capsule figure remains as the Suspense placeholder and the load-failure fallback. Uninspected (inspection budget exhausted).

**Budget change — 2026-10-02:** user authorised a third inspection ("run the third inspection") after inspection 2's fixes and the GLB hero landed; MAX_INSPECTION_ROUNDS raised from 2 to 3. Inspection 3 runs on `a25aabf`.

## Inspection 3 — 2026-10-02 (fresh Codex session, builder = Claude)
- Runner result: `scratchpad/claudex/inspect-3/claudex-2u6s4vja/result.json`. Fresh session `01a0fab0-487f-7022-8511-c29d92f70023`, CLI 0.154.0, model: CLI default, 561 s.
- Base `e7edf76`; inspected snapshot `cc301fa` (= `a25aabf` + log entry; plan SHA256 and 67 manifest hashes verified; GLB headers and the Blender generator inspected).
- Verdict: **REVISE** — 14 findings (1 high, 12 medium, 1 low). Limitations as before (static only; GLB appearance and device behaviour not assessed).

### Host arbitration (all accepted; fixes NOT yet made — fix budget 2/2 exhausted, awaiting the user's decision)
| ID | Sev | Position | Planned action |
|---|---|---|---|
| I3-01 | high | Accept | The pre-import copy must be recoverable from inside the app: keep it in durable app-private storage and add "Restore previous data" (validate → import) plus Share of that copy. |
| I3-02 | medium | Accept — a privacy regression I introduced in round 2 | The automatic copy goes back to private storage only; public export stays an explicit action. Help/confirm text re-checked. |
| I3-03 | medium | Accept | Snapshot + file write + replacement inside one DB transaction, so the connection's FIFO lock excludes every other writer for the whole swap. |
| I3-04 | medium | Accept | Field-level validity tracked centrally; a now-invalid field cancels its queued prefix patch; Finish blocked while any field is invalid. |
| I3-05 | medium | Accept | `restingHrRepo.set` and `profileRepo.update` validate against the column specs (integer bpm, target bounds). |
| I3-06 | medium | Accept | Import validates the series timeline: exactly one open series, calendar matching the profile, non-overlapping closed intervals. |
| I3-07 | medium | Accept | Unique muscle keys per revision; latest revision's muscle map must equal `exercise_muscle`. |
| I3-08 | medium | Accept | Closed-series boundary capped at today; every published period must have ended before today. |
| I3-09 | medium | Accept | Report metadata validated against the canonical period; `recompute` rewrites calendar and bounds from the results. |
| I3-10 | medium | Accept | `lastSession` collects every compatible performed entry of the latest workout containing the exercise. |
| I3-11 | medium | Accept | Archive/Restore only toggle `archived`; permanent deletion becomes a separate, labelled action. |
| I3-12 | medium | Accept | Frames between 33 ms and 1 s count as slow (3 fps must fall back); only gaps over 1 s are idle. |
| I3-13 | medium | Accept | Monthly chart ticks/tooltips use each report's retained calendar. |
| I3-14 | low | Accept | The report chart follows the range selector (periods ending inside the range) with a label saying so. |

GLB version 2 (built from the updated `tools/build_body.py`, byte-identical to the user's delivered files) replaced version 1 after this inspection; it is uninspected.

**Budget change — 2026-10-02:** user chose "fix round 3" after inspection 3; MAX_FIX_ROUNDS raised to 3 and MAX_INSPECTION_ROUNDS to 4 (one inspection after the fixes; if it still returns REVISE the loop stops and ships with the residual list).

### Fix round 3 (of 3) — 2026-10-02
| ID | Action taken |
|---|---|
| I3-01 / I3-02 | The pre-import copy is written only to app-private durable storage (`safety/pre-import-latest.json`, never Documents or the cache). Backup screen: "Restore previous data" (validates the copy and swaps it in; the replaced data becomes the new copy) and "Share that copy"; the confirmation and the post-import panel describe exactly this. |
| I3-03 | `performImport` runs snapshot → private write → `importAll` inside one `db.tx`; the connection's FIFO lock excludes every other writer for the whole swap (`importAll` now takes a `DbExecutor`). |
| I3-04 | `NumInput` reports validity per field to the screen (`invalidCount`); invalid text withdraws that field's queued prefix (`SetAutosave.dropField`) and a stored value never overwrites text while it is invalid; Finish is disabled and refuses while any field is invalid. |
| I3-05 | `profileRepo.update` and `restingHrRepo.set` validate against the backup column specs (`ProfileError('invalid_value: …')`); Settings writes resting HR only for whole numbers. Repair path: nothing has shipped, so no stored value can predate the rule. Test. |
| I3-06 | `seriesChecks` at import: exactly one open series, on the profile's calendar, start order without overlap, closed ones ending on/after their start, first starting no earlier than the profile. Tests. |
| I3-07 | Revision `muscles_json` must have unique keys and the latest revision's map must equal `exercise_muscle`. Tests. |
| I3-08 | `closedPeriodsOf`: boundary = min(end_date + 1, today) and every published period must end before today. Test with an imported future end date. |
| I3-09 | `reportChecks` at import: calendar equals the series', key/start/end equal the calendar's month containing `period_start`; `reportRepo.recompute` rewrites calendar and bounds from the computed period. Tests. |
| I3-10 | `lastSession` takes the latest workout containing the exercise, then every entry of that exercise in it (position order, same mode as the last entry). Test: an earlier missed-rep occurrence makes rule 1 win. |
| I3-11 | Library: Archive/Restore only toggle `archived`; "Delete" appears on archived exercises, asks for confirmation, and is refused (with a notice) when any workout uses the exercise. |
| I3-12 | `FrameBudget` treats only gaps over 1 s as idle; 330 ms frames (3 fps) now count toward the fallback. |
| I3-13 | Monthly chart ticks and tooltips use a label formatted with each report's retained calendar. |
| I3-14 | The monthly chart is titled "… · all months" (it does not follow the range selector, by design, and says so). |

Proof: `npx vitest run` → 196 passed; `npx tsc --noEmit -p tsconfig.json` clean. Next: inspection 4 (last; a REVISE there ends the loop with a residual list).

## Inspection 4 (last) — 2026-10-02 (fresh Codex session, builder = Claude)
- Runner result: `scratchpad/claudex/inspect-4/claudex-d5g5gzrp/result.json`. Fresh session `01a0fac3-6bb8-7aa0-ad7d-06a4003922c8`, CLI 0.154.0, model: CLI default, 427 s.
- Base `e7edf76`; inspected snapshot `2abf73a` (plan SHA256 and 69 manifest hashes verified; GLB headers and generator inspected).
- Verdict: **REVISE** — 9 findings (1 high, 7 medium, 1 low). "Core score gating and retained-rule calculations are consistent with the reviewed policy." Limitations as before.

### Residual list (loop stopped per the agreed rule; host positions, no fixes made)
| ID | Sev | Position | What it takes |
|---|---|---|---|
| I4-01 | high | Accept | Write the new private copy to a temp name and promote it only after the import transaction commits (a failed/crashed import keeps the previous copy). Small. |
| I4-02 | medium | Accept | Version the editing buffer: a save acknowledgement may only replace text if no newer edit happened. Small. |
| I4-03 | medium | Accept | On write failure, re-queue the captured patch only if the pending entry is still the same object. Small. |
| I4-04 | medium | Accept | Cardio duration must be > 0 in the input, repository and backup spec (the DB CHECK already says so); cardio writes join the flush/validity path. Small. |
| I4-05 | medium | Accept | Reload resting HR (and other DB-derived Settings state) after an import/restore. Small. |
| I4-06 | medium | Accept | Same-day calendar switch when reports exist: refuse (or close the series the day before) so the writer never produces a timeline the importer rejects; test updated. Small. |
| I4-07 | medium | Accept | Reduction rule computes from the actual load, then rounds down: 21.5 → 17.5, not 20. One line + test. |
| I4-08 | medium | Accept | `notify_time` validated as HH:mm with 00–23 / 00–59 in the schema, the profile writer and the CHECK. Small (a migration bump is not needed before first ship). |
| I4-09 | low | Accept | Include the "last reminder" text variant in the notification signature. Small. |

All nine are accepted and individually small; none affects scoring. The fix and inspection budgets are exhausted; a further round requires the user's authorisation.

**Budget change — 2026-10-02:** user chose "fix round 5 then run the ui-ux-suite polish"; MAX_FIX_ROUNDS 4, MAX_INSPECTION_ROUNDS 5. Order used: fixes → UI polish → one commit → inspection 5 (so the inspection covers the UI edits).

### Fix round 4 (the user's "round 5") — 2026-10-02
| ID | Action taken |
|---|---|
| I4-01 | The snapshot is written as `safety/pre-import-pending.json` inside the import transaction and promoted to `pre-import-latest.json` only after commit; a failed import deletes the pending file. `reconcileSafetyCopy` (run when the Backup screen opens) finishes a crash between commit and promotion by comparing the pending snapshot with the current data. Not unit-tested (Capacitor file API); reviewed by inspection. |
| I4-02 | `NumInput` remembers the last value it sent (`dirtyRef`); an incoming stored value replaces the text only when it equals that value (acknowledgement), so an older write can never overwrite a newer edit. |
| I4-03 | `SetAutosave.commit` re-queues a rejected patch only if the pending entry is still the same object; an in-flight write is tracked per set and a flush waits for it, then re-checks. |
| I4-04 | Cardio durations: backup spec range starts at 0.5 (the DB CHECK demands > 0); the input uses the same bounds, so 0 is invalid and blocks Finish through the validity registry. |
| I4-05 | Settings reloads resting HR (via `dataVersion`) when the Backup section reports a replacement. |
| I4-06 | `switchCalendar` refuses a same-day switch when the open series already has reports (`same_day_with_reports`, message in Settings EN/FA); the writer can no longer produce a timeline the importer rejects. Test updated. |
| I4-07 | The missed-rep reduction is computed from the actual load, then rounded down: 21.5 → 17.5. Test. |
| I4-08 | `notify_time` validated as HH:mm with hours 00–23 in the shared spec, the profile writer and the migration CHECK (migration 001 edited; nothing has shipped). Tests. |
| I4-09 | The last-of-horizon reminder carries `|last` in its signature (decided by the planner; the schema text follows it), so it is re-worded the day it stops being last. Test. |

### UI/UX suite Polish pass — 2026-10-02 (after fix round 5, before inspection 5)
Scope: the screens changed by the fix rounds (logger, Backup, Library, Trends monthly chart, hero), live at 375 px with seeded data. Found one Fail on the main logging path — kg/reps inputs squeezed to 18 px by the row's action buttons — fixed by moving the actions to their own line (inputs now 52×44 measured), and one Warning (destructive Restore styled like Share) fixed with the dialog-ellipsis convention. Report appended to `docs/ui-report.md` (self-audit, indicative 100 % after fixes). Included in the inspection-5 snapshot.

## Inspection 5 — 2026-10-02: NOT RUN (operational failure, not a verdict)
- Runner result: `scratchpad/claudex/inspect-5/claudex-3riryp_9/result.json`, status `failed`, 29 s, Codex CLI 0.154.0 exit 1.
- Cause (Codex stdout): "You have no credits remaining. Add credits to continue using the API" — the OpenAI account behind the Codex CLI is out of credits. Five reconnect attempts, then `turn.failed`. The prompt and snapshot (`3966376`, 69 files hashed) were prepared correctly.
- Consequence: snapshot `3966376` (fix round 5 + UI polish) is **uninspected**. This is not counted as approval and no other provider was substituted. To run it: add credits, then re-run the same `inspect` command (fresh session, base `e7edf76`).

## Inspection 5 (re-run after credits were added) — 2026-10-02 (fresh Codex session, builder = Claude)
- Runner result: `scratchpad/claudex/inspect-5b/claudex-yt64b6d4/result.json`. Fresh session `01a0fada-4fb4-7903-9d73-7f2a3ab3ceb3`, CLI 0.154.0, model: CLI default (not observable), 559 s.
- Base `e7edf76`; inspected snapshot `3966376` (plan SHA256 and 69 manifest hashes verified; both GLBs parsed).
- Verdict: **REVISE** — 5 findings (1 high, 4 medium). "Material defects remain in import recovery and workout persistence. Static review found no additional material scoring or notification defect." Limitations: static review only; device, crash, native file, release-upgrade, rendering and Persian interaction unverified.

| ID | Sev | Finding (reviewer) | Position |
|---|---|---|---|
| I5-01 | high | Crash recovery infers whether an import committed by comparing the pending snapshot with the current data, and only when the Backup screen mounts; a rolled-back import followed by ordinary edits makes the stale snapshot look committed and it overwrites the real undo copy. | Accept |
| I5-02 | medium | The transaction commits before the file promotion; a refused rename makes `performImport` throw after the data changed, so the app state is not reloaded and a retry overwrites the pending copy with the imported data. | Accept |
| I5-03 | medium | "Use plan" writes the planned values but does not reset the input's dirty marker, so the input keeps showing the typed value while the database holds the planned one. | Accept |
| I5-04 | medium | Cardio edits bypass the save manager: a failed write leaves the field showing the unsaved value and Finish does not retry it. | Accept |
| I5-05 | medium | `dropField` copies the pending object including its settled in-flight promise; `commit` then awaits the same promise and recurses forever, so Finish can hang. | Accept |

### Fix round 6 — 2026-10-02 (host = builder; **uninspected**: the inspection budget is exhausted, the loop is closed)
| ID | Action taken |
|---|---|
| I5-01 | New table `app_meta` (migration **002**, not part of any backup, so it survives the swap). `performImport` generates an import id, writes it into the pending copy and, inside the same transaction as the replacement, into `app_meta.last_import_id`. Recovery (`reconcileSafetyCopy`) promotes the pending copy only when its id equals the committed one and deletes it otherwise; it never looks at mutable data. It runs in `DbProvider` before any screen mounts, at the start of every import (under the data lock) and whenever the safety copy is read. Tests: `src/platform/backup.test.ts` (in-memory private store), including the reviewer's scenario (rolled-back import, then an edit, then recovery keeps the real undo copy). |
| I5-02 | After the transaction commits the import has happened: the generation is bumped and the call succeeds even if the promotion fails (logged); the pending copy is kept and finished by the next reconcile, which runs before the next import can write a new pending copy. `latestSafetyCopy`/`restoreSafetyCopy`/`shareSafetyCopy` take the DB and reconcile first, so a restore after a stuck promotion restores the committed pending copy, not the older one. Tests. |
| I5-03 | `NumInput` takes a `revision`; "Use plan" bumps the set's revision after its write (and after the refresh), which clears the dirty marker and the invalid state and shows the stored value. Verified in the browser: type 90, tap "Use plan" within the debounce → database 135, input 135. |
| I5-04 | `SetAutosave` → `Autosave`, keyed by row with a job kind (`set` → `updateSet`, `cardio` → `setCardio`). Both cardio fields queue through it (debounced, merged, retried by Finish, dropped when the text turns invalid). Finish flushes until nothing is queued or in flight (bounded), so edits made during the flush are written too. Verified in the browser: duration typed and Finish tapped immediately → completed workout holds the new duration. |
| I5-05 | Queued patches and in-flight writes are separate maps. `commit` takes the patch out of the queue before writing; a failed write is re-queued underneath anything newer; the flight entry is cleared in `finally`. `dropFields` touches only unsent changes. A settled promise can no longer be awaited twice. |
| (dev) | `DbProvider` shares one open attempt between concurrent calls: with two migrations, StrictMode's double effect in the dev build made two connections race on migration 2 (console error only; production runs the effect once). |

Proof: `npx vitest run` → 206 passed (8 new); `npx tsc --noEmit -p tsconfig.json` clean; logger smoke-tested in the browser preview (use-plan race, cardio autosave, Finish with a pending edit, dev DB upgraded 1 → 2). Debug APK rebuilt from this code. These edits have not been inspected by the other provider.

**Budget change — 2026-10-02:** user asked for "a sixth inspection on round 6"; MAX_INSPECTION_ROUNDS 6. Fresh Codex `inspect` session on `1a0d206`, base `e7edf76`, builder = Claude.

## Inspection 6 — 2026-10-02: NOT RUN (operational failure, not a verdict)
- Runner result: `scratchpad/claudex/inspect-6/claudex-ghcf0bc7/result.json`, status `failed`, 228 s, Codex CLI 0.154.0 exit 1.
- Cause (Codex stdout): "You have no credits remaining" — the OpenAI account behind the Codex CLI ran out of credits again, mid-session. Five reconnect attempts over two transports, then `turn.failed`. The prompt and snapshot (`1a0d206`, base `e7edf76`) were prepared correctly.
- Consequence: round 6 remains **uninspected**. Not counted as approval; no other provider substituted. To run it: add credits, then re-run the same `inspect` command (fresh session).

## Inspection 6 (re-run) — 2026-10-02 (fresh Codex session, builder = Claude)
- Runner result: `scratchpad/claudex/inspect-6b/claudex-w4znjp1v/result.json`, Codex session `01a0fafd-f6ce-7a42-a6eb-4f19ea9e662e`, CLI 0.154.0, model: CLI default (not observable), 555 s. Inspected HEAD `e294c54` (code identical to `1a0d206`; plan SHA256 and all 76 manifest hashes verified by the reviewer).
- **Runner status: `failed`** — "Changed directory/submodule needs explicit inspection: .claude/worktrees/ux-fixes/". Cause: the host created a git worktree *inside* the repository (`.claude/worktrees/`) to build the UX fixes while the review ran. The Codex turn itself completed normally (`turn.completed`), the reviewer noted the untracked directory, excluded it and confirmed "Tracked HEAD remained unchanged". Per the loop rules a failed runner result is **not** counted as a completed inspection round and never as approval; the reviewer's findings are nevertheless evidence and are acted on below. Lesson recorded: worktrees go outside the inspected checkout.
- Reviewer verdict in the completed turn: **REVISE** — 6 findings (1 high, 5 medium). "Static review found no additional material scoring or notification defect." Limitations as before.

| ID | Sev | Finding (reviewer) | Position |
|---|---|---|---|
| I6-01 | high | `readPrivateText` turns every native read error into "missing"; a transient read failure during restore makes reconciliation pick the older copy, and the following import promotes the right one and then overwrites it. | Accept |
| I6-02 | medium | Removing an exercise cancels its set keys only; a cardio patch queued under the entry id is retried against the deleted row and Finish can never complete. | Accept |
| I6-03 | medium | Remove-set/remove-exercise discard the queued patch before the store accepts the deletion; a refused deletion (completed workout) leaves the typed value on screen with nothing to save it. | Accept |
| I6-04 | medium | Finish checks validity only before the flush; an invalid edit typed during the flush withdraws its patch and completion proceeds. | Accept |
| I6-05 | medium | Onboarding promises name/DOB/height/sex are editable in Settings; they are not. | Accept — already fixed in the UX round (same finding as the ux-laws audit's Fail) |
| I6-06 | medium | Check-in reads "today" at render time; a screen left open across midnight loses its first edit to the new day's load. | Accept |

### Fix round 7 — 2026-10-02 (host = builder; **uninspected**)
| ID | Action taken |
|---|---|
| I6-01 | `readPrivateText` returns null only for the plugin's "does not exist" family of errors and rethrows anything else; recovery (`reconcileLocked`) therefore propagates a real read failure, so `performImport` and `restoreSafetyCopy` refuse to proceed until the pending copy can be read. Fault-injection test: an unreadable pending copy blocks import and restore, changes nothing, and the committed copy is restored once readable. |
| I6-02 | `Autosave.cancel` remembers a key whose write is in flight; that write's failure is neither re-queued nor reported. `removeEntry` retires the cardio key (entry id) as well as the set keys. |
| I6-03 | `removeSet` / `removeEntry` first commit the row's queued patches (a refused write keeps the row and its edit on screen), then delete, then cancel the keys. |
| I6-04 | Finish enters a `finishing` state: every input and action inside the logger is in a disabled `<fieldset>` and Finish/Discard are disabled until completion settles; after the flush, validity and the queue are re-checked before `complete`. |
| I6-05 | Fixed in the UX round (Settings › Profile editors); a note under the fields states that existing reports keep the inputs they were computed with (Recompute applies the change to them). |
| I6-06 | Check-in holds "today" in state and follows a date change (resume, or a 60 s tick) only when nothing is dirty; the editing buffer is never replaced under an unsaved edit. |

Proof: `npx vitest run` → 207 passed; `npx tsc --noEmit -p tsconfig.json` clean. Merged into `main` together with the UX fixes; debug APK rebuilt. Rounds UX and 7 are uninspected (budget exhausted; a further round needs the user's authorisation and a clean checkout).

**Budget change — 2026-10-02:** user asked for "the 7th run" on a cheaper Codex model, then named "sol, the mid pack model". MAX_INSPECTION_ROUNDS 7. A first attempt on `gpt-6-luna` was stopped by the host within a minute when the user changed the model (not a round, no output used).

## Inspection 7 — 2026-10-02 (fresh Codex session, builder = Claude)
- Runner result: `scratchpad/claudex/inspect-7b/claudex-6qq2imtg/result.json`, status **completed**. Session `01a0fb0e-7ba1-7d43-b08b-7f6207b9c2a4`, CLI 0.154.0, **requested model `gpt-6-sol`, effort `high`** (observed model: not reported). Codex warned "Model metadata for `gpt-6-sol` not found. Defaulting to fallback metadata". 287 s.
- Inspected the clean checkout at `60f6145` (rounds UX + 7), base `e7edf76`; plan SHA256 verified.
- Caveat: rounds 1–6 were reviewed by the CLI default (`gpt-6-astra`, high); this round used a lighter model, so its coverage is weaker evidence.
- Verdict: **REVISE** — 7 findings (5 medium, 2 low, no high). "Material defects remain in report comparability, cached source provenance, and post-import profile editing."

| ID | Sev | Finding (reviewer) | Position |
|---|---|---|---|
| IR-01 | medium | Changing sex recomputes old reports with the new TRIMP coefficients but the retained (old-sex) strength targets, under the same rules key. | Accept |
| IR-02 | medium | Settings' new name/DOB/height editors are initialised once; after an import they show the old profile and a blur can write the old name over the imported one. | Accept |
| IR-03 | medium | The content-only fingerprint ignores ids, so a best-lift workout deleted and re-logged identically leaves the report's "Open workout" link dead. | Accept |
| IR-04 | medium | "Repeat" deletes the open draft before building the repeat in a separate transaction; a failing repeat loses the draft. | Accept |
| IR-05 | medium | "Use plan" takes the typed patch before its write; a failed write still resets the input, so the typed value is lost. | Accept |
| IR-06 | low | Device checklist expects an inexact reminder "within a few minutes"; the plugin's idle-allowed alarm gives no such bound. | Accept |
| IR-07 | low | RELEASE.md's keytool line uses cmd.exe `%USERPROFILE%` and assumes the folder exists. | Accept |

### Fix round 8 — 2026-10-02 (host = builder; **uninspected**)
| ID | Action taken |
|---|---|
| IR-01 | Reports record the sex they were computed for (`inputs.sex`; older reports: inferred from which policy target set they hold). When the profile's sex differs, the retained rules keep their bias and cardio target but take the corrected sex's strength targets, so TRIMP and targets agree and the rules key changes (trend break shown). Test: sex corrected M→F with today's bias 0.9 → F targets, retained bias 0.5, new rules key, stable afterwards. |
| IR-02 | Settings' identity editors re-sync whenever the stored name/DOB/height change (import, restore), except the field that has focus. `NumberField` takes an optional fixed id for this. |
| IR-03 | `ensureReports` also recomputes a report when a lift's source set/workout no longer exists (completed), re-resolving the link while the score fingerprint stays content-only. Test: delete + identical re-log → same fingerprint, live link. |
| IR-04 | New `workoutRepo.repeatReplacingDraft` deletes the draft and builds the repeat in one transaction; the list screen uses it. Test: a failing repeat leaves the draft. |
| IR-05 | "Use plan" restores the taken patch underneath anything typed since (`Autosave.restoreSet`) when its write fails, and bumps the input revision only after success. |
| IR-06 | Checklist row 5: delivery is best-effort; record the observed delay; fail only if nothing arrives within the hour. |
| IR-07 | RELEASE.md gives the PowerShell command (creates the folder, calls the JBR keytool) and the cmd.exe variant. |

Proof: `npx vitest run` → 210 passed (3 new); `npx tsc --noEmit -p tsconfig.json` clean. Debug APK rebuilt and placed on the Desktop. Round 8 is uninspected.

**Budget change — 2026-10-02:** user said "run it" to an 8th inspection, scoped to the round-8 diff. MAX_INSPECTION_ROUNDS 8.

## Inspection 8 — 2026-10-02 (fresh Codex session, builder = Claude, scoped)
- Runner result: `scratchpad/claudex/inspect-8/claudex-2u23vl0c/result.json`, status **completed**, session `01a0fb17-c2c4-7632-8b13-ecacf95a7ea1`, CLI 0.154.0, requested model `gpt-6-sol`, effort `high`, 238 s.
- **Scope: base `60f6145` → `6ea9399`** (the 13 files changed by fix round 8), not the whole app.
- Verdict: **REVISE** — 3 findings (2 medium, 1 low). "The round-8 fixes address the reported failures, but two correctness edge cases remain."

| ID | Sev | Finding (reviewer) | Position |
|---|---|---|---|
| R8-01 | medium | During "use plan" the set's inputs stay editable; a value typed meanwhile is queued but the revision bump resets the input to the older stored plan. | Accept |
| R8-02 | medium | `sourcesPresent` only checks the ids exist; two identical workouts swapping dates keep the fingerprint and both ids, so the lift's date and link go wrong. | Accept |
| R8-03 | low | The checklist's new one-hour cutoff is still an unsupported deadline for an inexact notification. | Accept |

### Fix round 9 — 2026-10-02 (host = builder; **uninspected**), together with the UI/UX suite Polish pass below
| ID | Action taken |
|---|---|
| R8-01 | The set's fields, selects and the "use plan" button are disabled while "use plan" writes; the revision bump happens after, so no edit can land in between. |
| R8-02 | The provenance check requires the stored date, load, reps and RPE to still match the linked set; otherwise the report is recomputed and the link re-resolved. Test: two identical workouts swap dates → same fingerprint, link points at a workout with the shown date. |
| R8-03 | Row 5 has no pass/fail deadline: record the delay; non-delivery is noted for investigation, not as a timing failure. |

Proof: `npx vitest run` → 211 passed; `npx tsc --noEmit -p tsconfig.json` clean.
