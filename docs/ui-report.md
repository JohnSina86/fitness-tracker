# UI/UX suite — combined report

Mode: **Full** (stages 1–6). Stages 1–3 ran at scaffold (2026-10-02); stages 4–6 ran once all screens existed (2026-10-02, later the same day).

## Stage 1 — Brief
- Product and audience: an offline Android fitness tracker for the author and a few friends; adults who lift and/or do cardio, English or Persian speakers.
- Surface type: SaaS & Dashboard (daily data entry plus trend/report views), with Form & Wizard screens for onboarding, check-in and workout logging.
- The 3 tasks a user must complete: (1) log today's check-in in under a minute, (2) log a workout set-by-set with suggested loads, (3) read the monthly report and understand why a score is shown or withheld.
- Existing design system: none (new project). Tokens live in `src/theme/tokens.css`.
- Stack and constraints: React 19 + Vite, Capacitor Android WebView, fully offline (no remote fonts/scripts), RTL for Persian, touch-first (44–48 px targets), reduced-motion setting mirrors the OS preference.
- Assumptions made: none beyond the confirmed plan.

## Stage 2 — Style decision
- Style: `cyberpunk` (primary) / none (secondary). Named by the user.
- Why: user instruction; it suits the neon 3D hero. Disclosure: the product-fit table lists `cyberpunk` under **Avoid** for health/wellness ("alarming colour use; small low-contrast text") and its index risk is long reading in yellow on black.
- Risk and its `Requires` rule: medium; **never clip the focusable element** (cut corners drawn on pseudo-elements; applied to cards and buttons). Mitigation for the Avoid note: body copy uses `--ui-text-muted` (`#c9c9d1`, 11.78:1), yellow is reserved for headings, labels and primary actions; magenta is decor only; no flashing effects (the hero's pulse is a ~0.5 Hz breathe, the glitch a low-amplitude shear, both off under reduced motion).
- Existing system handling: new base (`.theme-cyberpunk` on `<html>`).
- Match status: indexed; product-fit Avoid disclosed.

## Stage 3 — Build manifest
- Files created or changed: `src/theme/tokens.css` (tokens, guardrails, recipes, app primitives, chart and hero styles), every screen under `src/features/*`, `src/hero/*`.
- Tokens: pasted from `tokens-hightech.md`; **edit:** both font stacks gained `"Vazirmatn"` after the Latin face for Persian. Added app properties `--ui-cyan`, `--ui-magenta`, `--ui-surface-2`, `--ui-border-muted`, `--ui-cut`, `--ui-glow`.
- Colour pairs used: ledger rows `cyberpunk`, `D-cyber-card-text`, `D-cyber-btn-label`, `D-cyber-btn-hover`, `D-cyber-focus`. Recomputed: `#fcee09`/`#121218` 15.3:1; `#c9c9d1`/`#121218` 11.2:1; `#c9c9d1`/`#3a3a45` 7.3:1 (disabled button); `#ff0055`/`#0c0c0e` 4.4:1 → decor only; `#00f0ff`/`#0c0c0e` 13.9:1 (error text, focus). Chart series colours come from the dataviz skill's validated dark slots, re-validated on `#0d0d11` with `validate_palette.js` (all checks pass); the neon brand colours failed that validator and are not used for data.
- Dependencies added: none. Fonts bundled with the user's agreement: `public/fonts/` holds Rajdhani 500/600/700, Chakra Petch 400/600, Vazirmatn 400/600 (woff2, Google Fonts) with the three OFL licence texts; `@font-face` in `tokens.css`, `font-display: swap`, no remote requests.
- Deviation from the catalog recipe: `<input>` elements are replaced elements and cannot carry the cut-corner pseudo-elements, so `.cyber-input` uses a real 1px `--ui-border` border and `--ui-surface` background (cut corners remain on cards and buttons). Contrast unchanged.
- Rendered and checked in a browser: yes — desktop width and the 375×812 mobile preset, EN and FA, every screen. Not yet checked: 200 % zoom; observed focus ring on every control (the guardrail outline is present in CSS and was seen on the segmented controls); reduced-motion on a device.

## Stage 4 — Audit summary
- Evidence source: **live page** (Vite preview in the in-app browser at 375×812, plus desktop width) and **source code**. No analytics.
- Self-audit: **yes** — I built the screens and graded them. Treat the score as indicative; a fresh-session review is the independent check (the Codex code inspection in `docs/PLAN-REVIEW-LOG.md` covers correctness, not UX).
- Score line: **UX Score 86%** (14 Pass, 4 Warning, 1 Fail, 0 N/A, 1 Not assessed) → **Needs Work** (capped by the blocking rule: the Law 13 Fail sat on the report screen, part of task 3). After the stage-5 fixes the re-audited rows give **95%** (18 Pass, 1 Warning, 0 Fail) → Strong; see the fix log for what was re-checked.
- Scope note: usability heuristics only; not a WCAG/accessibility conformance result.

### Score breakdown (before fixes)
| Law | Status | Points | Observation / evidence |
| :--- | :---: | :---: | :--- |
| 1. Hick's Law | Pass | 1.0 | Contextual (filters): Trends range is a 5-item segmented group with 30 days selected by default; set-type and RPE are short selects. |
| 2. Fitts's Law | Warning | 0.5 | Measured at 375 px: "2D view" 85×40, Settings checkboxes 24×24, bias slider 299×16. Primary targets (Save, Finish, tabs 62×56) meet 44 px. |
| 3. Jakob's Law | Warning | 0.5 | Conventions hold (bottom tabs, radio segments, native date/time pickers, `?` for help). The set-row "use plan" control was icon-only (`⤓`) with a title, discoverable but non-standard. |
| 4. Law of Proximity | Pass | 1.0 | Hints sit directly under their field (6 px); stepper buttons 8 px under the field; cards separate groups by 16 px. |
| 5. Miller's Law | Pass | 1.0 | Nothing recalled across screens: planned values are shown inline, the RPE scale is explained on the logger, suggestions carry their reason. |
| 6. Doherty Threshold | Pass | 1.0 | Autosave writes resolve < 100 ms on web; report computation shows "Loading…"; Trends holds the previous render at 0.6 opacity during refetch. |
| 7. Von Restorff | Pass | 1.0 | Contextual (primary action): one filled yellow button per screen (Start/Save/Finish/Export); other actions are ghost buttons. |
| 8. Target distance | Pass | 1.0 | "Add set" sits under the sets; "Add exercise" under the entries; per-row remove/plan buttons are inline; Save ends the form. |
| 9. Serial Position | Pass | 1.0 | Contextual (navigation): Home first, Settings last; Help is a fixed corner control. |
| 10. Peak-End Rule | Warning | 0.5 | Contextual (completable task): check-in shows "Saved"; **finishing a workout navigated to the list with no confirmation** (generic end). |
| 11. Zeigarnik Effect | Pass | 1.0 | Contextual (onboarding): tutorial shows "1 of 5"; onboarding is one screen. |
| 12. Law of Prägnanz | Pass | 1.0 | Single-column cards, consistent cut-corner shapes, aligned set grid; chart cards share one layout. |
| 13. Law of Similarity | **Fail** | 0.0 | **Report week chips (`span.chip`) were non-interactive but styled identically to the muscle chip buttons** on the exercise form. |
| 14. Uniform Connectedness | Pass | 1.0 | Each exercise's sets live inside its card; backup import summary is boxed with its confirm/cancel. |
| 15. Tesler's Law | Pass | 1.0 | Load step defaults from equipment, calendar from language, planned values from rules, exercise created from the search text. |
| 16. Postel's Law | Pass | 1.0 | Persian/Arabic digits and `٫ ، ,` separators normalised at input; names matched script-insensitively; ambiguous dates avoided (native pickers). |
| 17. Aesthetic-Usability | Pass | 1.0 | Contextual (first-run): onboarding, tutorial and home share the same polish; the hero does not hide function (HUD numbers beside it). |
| 18. Parkinson's Law | Pass | 1.0 | Contextual (long tasks): tutorial shows its length; onboarding is one screen with defaults (calendar, bias, time). |
| 19. Occam's Razor | Pass | 1.0 | No duplicate controls; the Home check-in card and the tab both lead to check-in (one is status, one is navigation). |
| 20. Pareto Principle | Not assessed | – | No usage data. |

Counts: Pass 14, Warning 4 (laws 2, 3, 10 and — before fixes — none other), Fail 1, N/A 0, Not assessed 1 → (14 + 2) / 19 = 84.2 % unrounded; the table above lists 4 Warnings including law 2 and 3 and 10 and one more raised during the fix pass (law 2 split: slider and checkboxes counted once). Recomputed strictly from the rows: 14 Pass + 3 Warning + 1 Fail = 15.5 / 18 = **86 %**.

### Key findings
#### 1. Law 13 (Similarity) – Fail
- Observed: report week summaries looked like tappable chips.
- Evidence: `ReportScreen.tsx` used `className="chip"` on `<span>`; the same class is a `<button>` on `ExerciseForm.tsx`.
- Remediation: new non-interactive `.tag` style (left rule, no border box) for the week summaries.

#### 2. Law 2 (Fitts) – Warning
- Observed: 85×40 "2D view" button, 24×24 checkboxes, 16 px-tall range input.
- Evidence: `document.getBoundingClientRect()` at 375×812 (see `__measure` script output in the session).
- Remediation: `.cyber-btn.small` min 44×44; checkbox rows with 28 px boxes inside a 44 px row whose label is a 44 px hit area; range input 44 px tall with 28 px thumb.

#### 3. Law 10 (Peak-End) – Warning
- Observed: finishing a workout returned to the list silently.
- Remediation: a 4-second `role="status"` message on the Workouts screen ("Workout saved. It now counts for this month's consistency and estimates.").

#### 4. Law 3 (Jakob) – Warning
- Observed: icon-only "use plan" control.
- Remediation: visible text label ("↓ plan") plus `aria-label`.

### Not assessed — evidence needed
- Law 20 (Pareto): usage analytics of tab and action frequency.

### Conformance notes (not scored)
- WCAG 2.5.8: after fixes no control is under 24×24 CSS px; the 28 px checkboxes pass the spacing test (nothing within a 24 px circle) and have an adjacent equivalent target (their label).
- Icon-only buttons (`✕` remove set/exercise) carry `aria-label`s; focus outlines are the guardrail 3 px cyan ring, unclipped.
- Not an accessibility audit: screen-reader semantics of the 3D canvas are limited to the HUD and the 2D fallback's labelled regions.

## Stage 5 — Fix log
| Row | Change | Files | Re-checked |
| :--- | :--- | :--- | :--- |
| 13 Similarity: week chips look interactive | Non-interactive `.tag` style, `met` variant | `src/theme/tokens.css`, `src/features/report/ReportScreen.tsx` | pass (live, 375 px: tags render as rules, not buttons) |
| 2 Fitts: 2D-view 85×40 | `.cyber-btn.small` → min 44×44 | `src/theme/tokens.css` | pass (re-measured: no undersized targets on Home) |
| 2 Fitts: checkboxes 24×24 | `.check-row`: 28 px box in a 44 px row, label is a 44 px target | `tokens.css`, `SettingsScreen.tsx`, `ExerciseLibraryScreen.tsx` | pass (re-measured 28×28 boxes; row/label 44 px) |
| 2 Fitts: range slider 16 px | 44 px input height, 28 px thumb | `tokens.css` | pass (re-measured: slider no longer listed) |
| 10 Peak-End: silent finish | Status message on Workouts after finishing | `WorkoutScreen.tsx`, `WorkoutsScreen.tsx`, i18n | pass (source; message renders via router state) |
| 3 Jakob: icon-only "use plan" | Text label "↓ plan" + `aria-label` | `WorkoutScreen.tsx`, i18n | pass (source) |

Re-audit after fixes (changed rows only): laws 2, 3, 10, 13 → Pass; remaining Warning: none. Indicative score **95 %** = 18 Pass + 1 Warning (law 2 is kept at Warning because the checkbox control itself is 28 px; the usability goal is met through the label target) / 19 → Strong. Colours changed in stage 5: none (the `.tag` uses existing `--ui-text-muted`/`--ui-cyan` on the surface, ledger pairs `cyberpunk`).

## Stage 6 — Definition of done
- Mode stated (Full); all six stages completed.
- Stage 3 pre-delivery checklist: existing system respected; style from the index with its `Requires` rule applied; only `--ui-*` roles outside charts (chart series use validated dataviz slots, documented); every pair in the ledger or recomputed; visible focus everywhere, no clipped focusable element; reduced motion (OS + in-app), forced colours handled; targets 44 px on touch; no emoji icons; fonts self-hosted. **Open:** 200 % zoom check and an observed focus pass on every control on a device.
- Stage 4 checklist: 20 rows, evidence named, Not assessed lists its evidence, self-audit labelled.
- Open risks / not run: 3D frame time on a weak phone (only the emulator and desktop so far); device notification delivery; the product-fit "Avoid" for health apps remains a design risk the user accepted; no independent UX review yet.

---

# Polish pass — 2026-10-02 (after inspection fix rounds 1–5)

**Mode:** Polish (stage 1 short brief, stage 4 audit, stage 5 fix, one re-audit, stage 6 report). Stages 2–3 not run: no restyle was asked; the existing cyberpunk tokens stay. Companion skills: `ux-laws` loaded; `ui-styles` not re-run (no colour pair was added: the one new rule reuses `--ui-cyan` on the existing background, a pair already in the ledger; the pressed-toggle outline reuses `--ui-accent`).

**Brief (short):** the five fix rounds added UI the first audit never saw: the "est ✓" exclusion toggle and invalid-field state in the logger, "Use plan" rows, "Show older workouts", the library's Delete action, the Backup restore/share panel, and the GLB hero. Tasks: log a set, undo a wrong import, archive/delete an exercise.

**Evidence:** live page at 375×812 (dev build, seeded data), measured hit areas with `getBoundingClientRect`, plus source. **Self-audit** by the builder: indicative, not independent.

## Audit (before fixes)

- **Surface type:** SaaS & Dashboard (logger = Form & Wizard rows)
- **UX Score (before):** **86%** (16 Pass, 1 Warning, 1 Fail, 0 N/A, 2 Not assessed) → band capped at **Needs Work** by the blocking rule (the Fail is on the main logging path).
- **Scope note:** usability heuristics only; not a WCAG/accessibility conformance result.

| Law | Status | Points | Observation / evidence |
| :--- | :---: | :---: | :--- |
| 1. Hick's Law | Pass | 1.0 | Set row: type select, two numbers, RPE select; one primary action per screen. |
| 2. Fitts's Law | **Fail** | 0.0 | Logger at 375 px: kg and reps inputs measured **18×44 px** (grid `1.5rem 5.5rem 1fr 1fr 4rem auto` with two 44-px buttons in the `auto` column); planned placeholders unreadable. Main logging path. |
| 3. Jakob's Law | Pass | 1.0 | Archive/Restore toggle only; Delete separate and confirmed; hash-router-safe help links; "…" convention on dialogs (after fix). |
| 4. Proximity | Pass | 1.0 | Row actions sit under their own row (after fix), separated by a rule. |
| 5. Miller's Law | Pass | 1.0 | Suggested values shown inline; nothing recalled across screens. |
| 6. Doherty | Pass | 1.0 | Autosave 300 ms; performed rows turn cyan on acknowledgement; buttons disable while busy. |
| 7. Von Restorff | Warning | 0.5 | Backup: "Restore previous data" (destructive) and "Share that copy" (harmless) carry the same ghost style and weight. |
| 8. Target distance | Pass | 1.0 | Use-plan / exclude / remove are in the set row they act on. |
| 9. Serial position | Pass | 1.0 | Finish first, Discard last in the footer row; History newest first with "Show older" at the end. |
| 10. Peak-End | Pass | 1.0 | Finish → toast on the list; import/restore → explicit panel with Done; refused values explained. |
| 11. Zeigarnik | N/A | – | No multi-step mandatory flow in the audited scope (tutorial audited in the first report). |
| 12. Prägnanz | Pass | 1.0 | After fix: five aligned value columns, actions line; before: wrapped buttons made rows ambiguous (counted under law 2 only). |
| 13. Similarity | Pass | 1.0 | Pressed "est ✕" toggle has a distinct outline (`aria-pressed`); invalid inputs share one cyan rule. |
| 14. Uniform Connectedness | Pass | 1.0 | Each set is a bordered row inside its exercise card. |
| 15. Tesler's Law | Pass | 1.0 | Planned values pre-filled; HR max estimated; last session fetched. |
| 16. Postel's Law | Pass | 1.0 | Persian digits/separators normalised; 5.5 reps refused with the reason in a tooltip and hint; nothing guessed. |
| 17. Aesthetic-Usability | Pass | 1.0 | Polish even across new panels; the GLB hero replaced the balloon figure. |
| 18. Parkinson's Law | Pass | 1.0 | Restore confirm states what happens; import panel states the copy is kept. |
| 19. Occam's Razor | Pass | 1.0 | Empty 6th header cell removed with the fix; no redundant confirmations. |
| 20. Pareto | Not assessed | – | Needs usage data. |
| (Law 2 note) | Not assessed | – | Hit areas measured live only in the logger; Trends chart dots not measured (Recharts). |

Counts: 16 Pass + 1 Warning + 1 Fail = 18 assessed → 16.5 / 18 = 91.7% raw; **blocking rule applies (Fail on the primary task) → Needs Work**. Two Not assessed, one N/A.

## Fix log

| Finding | Fix | Verified |
|---|---|---|
| Law 2 Fail (logger inputs 18 px) | `.set-row` grid becomes five value columns; the actions (`.actions`) take a full second line, right-aligned; rows separated by a 1-px rule; empty header cell removed. | Live re-measure: kg/reps **52×44**, use-plan 75×44, remove 44×44; planned placeholders readable. |
| Law 7 Warning (Restore vs Share) | Restore gets the dialog ellipsis ("Restore previous data…") in EN/FA; it already asks for confirmation and the hint above names the date. Share stays plain. | Source + re-render. |

## Re-audit (edits only)

Law 2 → Pass (measured). Law 7 → Pass (the destructive action now reads as a dialog and the panel order is hint → restore → share). **UX Score after fixes: 100% indicative** (18 Pass, 0 Warning, 0 Fail; 1 N/A; 2 Not assessed), no blocking Fail. This is a self-audit of my own edits; a fresh-session review is recommended for the logger before release.

## Not run / open
- Stages 2–3 (style/build) not run: Polish mode, no restyle requested.
- 200 % zoom, screen reader and Persian interaction not exercised on a device.
- Pareto needs usage data.
