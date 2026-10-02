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
