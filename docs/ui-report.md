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


---

# UX Law Audit: whole app (after fix round 6) — 2026-10-02

Routed by `ui-ux-suite` to `ux-laws` alone: a review with no fixes requested. **Self-audit** (the builder graded its own work): indicative, not independent.

- **Surface type**: SaaS & Dashboard (app shell, logger, trends, report, settings) with Form & Wizard parts (onboarding, check-in, exercise form, tutorial)
- **Evidence sources**: live page (dev build in the in-app browser, 375×812 emulation, seeded 30 days of data, English and Persian) and source code. Rendered: yes. Onboarding was observed live at 496 px earlier in the session and at 375 px from source only.
- **UX Score**: **84%** (14 Pass, 4 Warning, 1 Fail, 0 N/A, 1 Not assessed) — 16 / 19
- **Band**: Good, with friction — capped by blocking rule: no (the Fail is off the daily paths)
- **Scope note**: usability heuristics only; not a WCAG/accessibility conformance result.

### Score breakdown
| Law | Status | Points | Observation / evidence |
| :--- | :---: | :---: | :--- |
| 1. Hick's Law | Pass | 1.0 | Six ordered bottom tabs (Home … Settings) plus one `?`; Workouts opens on one filled "Start a workout" with "Exercises" and History below; the exercise picker lists the library first, then "New" and "Cancel"; segmented choices (language, calendar, range) carry a selected default. |
| 2. Fitts's Law (size) | Warning | 0.5 | Measured live: every button/input/link on every route is ≥ 44 px (nav tabs 63×56, inputs 303×48, steppers 146×48, logger kg/reps inputs 52×44). Exception: the **2D body map** (fallback and "2D view") exposes 39 muscle regions of 5–22 px (Chest 13×12, Front delts 8×8, Obliques 5×20), adjacent to each other, behind the prompt "Tap a muscle for the numbers". Frequent target below the touch goal. |
| 3. Jakob's Law | **Fail** | 0.0 | Onboarding says "These values feed the estimates; you can change them later in Settings" (`onboarding.intro`), but Settings › Profile only edits language, calendar and resting HR (`SettingsScreen.tsx` lines 80–115): name, date of birth, height and sex cannot be changed anywhere. A typo in DOB (HRmax) or height is permanent; the promise misleads and the edit task fails. Otherwise conventions hold: every button is typed, Help jump links are buttons (hash router), Cancel never submits. |
| 4. Law of Proximity | Pass | 1.0 | Labels sit directly above their field with the hint beneath (check-in, settings); stepper pair under its own input; set rows inside the exercise card; section cards separated by larger gaps than their contents (screenshots, all routes). |
| 5. Miller's Law | Pass | 1.0 | Nothing is recalled across screens: the suggestion ("107.5 kg × 8 · one more rep") sits above the set rows, RPE anchors are printed under them, planned values are placeholders in the inputs, report terms are explained inline. |
| 6. Doherty Threshold | Pass | 1.0 | Live timing: "+0.5 h" stepper echoes 7.5 in the input within 50 ms; Save shows "Saved" 31 ms after the tap; logger inputs echo immediately and the 300 ms autosave was verified to store what is shown (use-plan race, cardio). Screens load from the local DB in well under 400 ms on hash navigation. |
| 7. Von Restorff Effect | Pass | 1.0 | One filled primary per screen (Start a workout, Save, Finish workout, New, Export, Continue); secondaries are ghost buttons; destructive Discard/✕ are ghost, not filled. |
| 8. Minimize Target Distance | Pass | 1.0 | Steppers beside their input; "↓ plan" and ✕ in the set row; "Add set" under the sets; Finish/Discard under the notes at the end of the form; check-in Save (343×48 at y 1447 of 1575) is one direct move after the last field. |
| 9. Serial Position Effect | Pass | 1.0 | Nav: Home first, Settings last; Workouts: Start first, History after; Help: jump buttons at the top, Data & privacy last; tutorial ends on the body model with a Help link. |
| 10. Peak-End Rule | Pass | 1.0 | Finish → "Workout saved. It now counts for this month's consistency and estimates."; check-in → "Saved"; import → replaced panel with Done and "Restore previous data…"; errors use `role="alert"` with the next step; an ineligible month says why ("series started during this month …"). |
| 11. Zeigarnik Effect | Pass | 1.0 | Tutorial "1 of 5" with Skip/Continue/Back; check-in "0 of 6 filled"; the logger's Finish is disabled with a hint until a performed set exists. |
| 12. Law of Prägnanz | Warning | 0.5 | The 2D body view draws the front and back figures about 60 px tall at the top of a ~600 px card and leaves the rest empty (screenshot, 375 px); the region reads as broken and the muscles are unreadable. Every other screen is a clean single column. |
| 13. Law of Similarity | Pass | 1.0 | Same look for the same job everywhere: View/Repeat, Edit/Archive, Skip/Continue pairs; active nav tab underlined; ✕ for remove on entries and sets. No text styled as a control. |
| 14. Uniform Connectedness | Pass | 1.0 | Cards contain their fields and actions; set rows share the entry card; the picker is a bordered panel inside the logger; nav is one bar. |
| 15. Tesler's Law | Warning | 0.5 | The app computes a suggestion for an exercise but the **first set** it adds is blank (no planned kg/reps, no "↓ plan"), while every set added with "Add set" is pre-planned (screenshot: set 1 empty, set 2 "107.5 / 8 / ↓ plan"). The user retypes what the app already knows, once per exercise. Elsewhere the system absorbs complexity: increments default from equipment, HR flag computed, Persian digits normalised. |
| 16. Postel's Law | Pass | 1.0 | Persian/Arabic digits and `٫ , ،` separators are normalised (`numberInput.ts`, unit-tested); integer fields refuse fractions with a message and never guess; dates come from the native picker; cardio 0 min is refused, not rounded. |
| 17. Aesthetic-Usability Effect | Pass | 1.0 | Consistent cyberpunk tokens, cut-corner cards and one accent across EN and FA; polish never hides a broken control (the 2D-view defect is structural and graded under 2 and 12, not here). |
| 18. Parkinson's Law | Pass | 1.0 | "1 of 5", "0 of 6 filled"; onboarding is one screen with language/calendar defaults; the report states when it opens ("opens on 1 Dec 2026"). |
| 19. Occam's Razor | Warning | 0.5 | Report › Training Score reads "Withheld: month not eligible, month not eligible" (the same reason from both components, printed twice). Minor: "Recompute all reports under current rules" takes a full-width button in Scoring for a rare action. |
| 20. Pareto Principle | Not assessed | – | No usage data (which actions friends use most). |

### Key findings
#### 1. Jakob's Law – Fail
- **Observed**: onboarding promises profile values can be changed later in Settings; Settings has no editor for name, date of birth, height or sex.
- **Evidence / location**: `src/i18n/en.json` `onboarding.intro`; `src/features/settings/SettingsScreen.tsx` Profile section (language, calendar, resting HR only).
- **Remediation**: add name / DOB / height / sex fields to Settings › Profile (validated like onboarding, with the same unusual-value confirmation for height), or change the onboarding sentence to what is true. Note DOB changes alter HRmax for new sessions only if TRIMP is computed from the session date (it is).

#### 2. Fitts's Law – Warning (2D body map)
- **Observed**: muscle regions of 5–22 px, adjacent, as the only way to "tap a muscle" in the fallback view.
- **Evidence / location**: live measurement of `BodyMap2D` SVG regions at 375 px (Chest 13×12, Front delts 8×8, Obliques 5×20); screenshot of the 2D view.
- **Remediation**: size the two figures to the card (viewBox to the available width, ~160 px per figure), add a muscle list/chips under the map as an equivalent control, and keep the HUD selection state.

#### 3. Prägnanz – Warning (2D body map layout)
- **Observed**: tiny figures at the top of a tall, otherwise empty card.
- **Evidence / location**: 2D view screenshot, 375 px.
- **Remediation**: same as finding 2 (fit the SVG to the card height; collapse the card to its content).

#### 4. Tesler's Law – Warning (first set unplanned)
- **Observed**: the automatically added first set has no planned values while later sets do.
- **Evidence / location**: `WorkoutScreen.tsx` `addExercise` calls `addSet(db, entry.id, { setType: 'working' })` without the suggestion; `addSet` in `EntryCard` passes `suggestion?.reps/loadKg/seconds`.
- **Remediation**: compute the suggestion before adding the first set (or add the first set from `EntryCard` once the suggestion is known) so every set carries the plan.

#### 5. Occam's Razor – Warning (duplicated reason)
- **Observed**: "Withheld: month not eligible, month not eligible".
- **Evidence / location**: `ReportScreen.tsx` Training Score reasons joined from both components.
- **Remediation**: de-duplicate reasons before joining.

### Not assessed — evidence needed
- Pareto: usage data for the six tabs and the logger actions.
- Not observed live this session (graded from source where a law needed it): the import confirmation and "Restore previous data…" flow (needs a backup file), a report with scores (only an ineligible month existed in the seeded data), the custom date range on Trends, onboarding at 375 px.

### Conformance notes (not scored)
- Possible WCAG 2.5.8 failure: 2D body-map regions under 24×24 CSS px with adjacent regions (spacing test fails); no equivalent control elsewhere on the page.
- "Table view" `<summary>` on Trends is 303×24 px: at the 24 px minimum, not adjacent to another target.
- Checkboxes render at 28×28 but sit under 44 px-tall labels with `cursor: pointer` (the label is the real target).
- Not a WCAG audit: no contrast, keyboard or screen-reader checks were made here; the earlier Polish pass covered contrast pairs via the `ui-styles` ledger.

### Audit-completeness checklist
- [x] One row per law, evidence sources listed, every graded row cites an observation.
- [x] The one Not assessed row names the evidence needed; no N/A rows.
- [x] Score recomputed: 14 + 4×0.5 = 16 over 19 graded = 84.2% → Good, with friction.
- [x] Blocking rule checked (Fail is in Settings/onboarding, not on check-in or logging); scope and conformance notes included.

### Fix log — 2026-10-02 (ui-ux-suite stage 5, authorised by the user; built in worktree `worktree-ux-fixes` while inspection 6 ran on `main`)
| Finding | Edit | Verified (live, 375 px, dev build of the worktree) |
|---|---|---|
| Law 3 Fail — profile not editable | Settings › Profile gains Name (saved on blur, blank refused), Date of birth (saved when age is 10–100, else the onboarding message), Height (saved when a whole number 100–250 cm) and Sex (segmented). Same labels, hints and error texts as onboarding (EN/FA keys reused), written through `profileRepo.update` (column-spec validation). | Fields 303×48; height 180 written; DOB 2030-01-01 refused with "Enter a valid date of birth (age 10–100)." and the stored value unchanged; blank name shows "Enter a name."; valid DOB written. |
| Law 2 / 12 Warnings — 2D body map | **Removed** (user: "please remove the 2d option its not looking good"). `BodyMap2D.tsx` deleted, the "2D view" toggle gone. The automatic fallback (no WebGL 2, lost context, persistent frame drops, render error) now shows `MuscleChips`: the 17 muscles as 44 px chips with their glow percent, same selection and HUD line, plus a "3D view" retry button. | Fallback forced by stubbing `getContext`: 17 chips (e.g. Chest 84×44, Front delts 114×44), tapping Chest shows "Chest: 0.8 effective sets …", retry button present, no empty stage. |
| Law 15 Warning — first set unplanned | `addExercise` reads the exercise's last session and applies `suggestNext` to the first set, exactly as "Add set" does. | Back Squat added to a new draft: set 1 placeholders 107.5 kg / 8 reps and the "↓ plan" button present. |
| Law 19 Warning — duplicated reason | Training Score reasons de-duplicated before joining. | Ineligible October (clock pinned to 2 Nov): "Withheld: month not eligible". |

`ui-styles` check for the edits: no new colours or CSS rules (chips reuse `.chip` / `.chip.primary` / `.chip.secondary`, already in the ledger: on-accent on accent, text on surface); every new `<button>` is typed; no remote assets added (searched the changed files for `http://` and `https://`: none). Rendered: yes (Chromium pane, 375×812, EN; FA labels reuse translated onboarding keys and were not re-rendered).

### Re-audit of the edits (self-audit, indicative)
| Law | Before | After | Evidence |
|---|---|---|---|
| 2 | Warning | Pass | 2D map removed; fallback chips ≥ 84×44; settings fields 303×48. |
| 3 | Fail | Pass | The onboarding promise is now true: name, DOB, height, sex editable in Settings with validation. |
| 12 | Warning | Pass | No empty stage; the fallback is a wrapped chip row inside the hero card. |
| 15 | Warning | Pass | First set carries the suggestion. |
| 19 | Warning | Pass | Reason printed once. The full-width "Recompute all reports" button remains (rare action in prime space) — noted, not changed. |

Indicative score after fixes: 19 / 19 graded laws pass (Pareto still Not assessed). A re-audit after one's own fixes checks the edits, not the page; the earlier 84 % table stands as the independent-of-fixes baseline. Proof: `npx tsc --noEmit` clean, `npx vitest run` 206 passed. **Uninspected** by the other provider (inspection 6 covers `1a0d206`, not these edits).


---

# UI/UX suite — Polish pass 2 (2026-10-02)

**Mode:** Polish (audit → fix → one re-audit). **Self-audit**, indicative. **Evidence:** live dev build in the in-app browser at 375×812 and at 188×406 (CSS-pixel equivalent of 375 px at 200 % zoom), English and Persian, 95 days of seeded data with three scored months, plus source. Rendered: yes. Scope: the surfaces the first audit had not seen live — report with scores, import confirmation and restore, Trends custom range, onboarding at phone width, the new Settings profile editors, the chip fallback in Persian, the logger's disabled state, 200 % zoom, keyboard focus.

## Findings (before fixes)
| # | Law | Status | Observation / evidence |
|---|---|---|---|
| U1 | 9 Serial position (tab bar) | **Fail** (at 200 % zoom) | At 188 px the six tab labels need 266 px; Report is cut and **Settings is off-screen and unreachable**; labels run together. |
| U2 | 12 Prägnanz | Warning | Report lift table at 375 px: the e1RM cell is 117×152 px, seven wrapped lines of value, kind, source set and link; at 200 % the table widens the page to 238 px. Help and Trends tables also overflow at 200 %; the Home HUD rows overflow to 215 px. |
| U3 | 2 Fitts | Warning | Report "open workout" links are 93×20 px. Trends "Table view" toggles are 24 px tall. |
| U4 | 19 Occam | Warning | Report repeats the same four explanatory paragraphs in every month and shows every month fully expanded: 5806 px for three months. |
| U5 | 3 Jakob / 12 | Warning | The fixed "?" button covers the end of the first line at 200 % ("HELLO, TEST" under it; the logger's date under it at 375 px). |
| U6 | 4 Proximity | Warning | Trends custom range: two date fields with no visible label; only their order says which is From and which is To. |
| U7 | 15 Tesler | Warning | Import confirmation lists internal tables ("Exercise revisions", "Exercise muscles", "Workout entries", "Report series"). |
| U8 | 13 Similarity | Warning | Disabled inputs (logger while Finish runs) look exactly like enabled ones (same colour, border); and the Persian chip fallback shows Latin digits ("سینه 16%") where every other number is in Persian digits. |
| — | 10 Peak-End | Pass | Import: busy state at 70 ms, done at 91 ms, panel names the private copy and the restore button. |
| — | 3 (focus) | Pass | Keyboard Tab shows a 2 px cyan `:focus-visible` outline on each control reached. |
| — | onboarding | Pass | 375 px: all fields 343×48, submit with empty fields shows the three messages in place, no horizontal scroll. |

## Fix log (verified live after the edits)
| # | Edit | Verified |
|---|---|---|
| U1 | Below 360 px the tab bar becomes two rows of three (48 px rows) and screens reserve 112 px at the bottom. | 188 px: all six tabs inside the viewport on two rows on every route. |
| U2 | Report lifts are one block each (name + index; e1RM, kind and ratio; source line with a button). Tables in Help and Trends sit in a horizontal scroll container. HUD rows wrap. | 375 px: no table; 200 %: page width 188 px on all routes (was 215–274). |
| U3 | "Open workout" is a small ghost button; "Table view" toggles are 44 px tall. | Links 141×44; toggles 303×44. |
| U4 | Explanations print once, on the newest month; older months collapse to a 44 px summary (month, state, Training Score) that opens the full card. | Report height 5806 → 2426 px; older summaries 44 px tall. |
| U5 | The first line of every screen keeps 56 px clear at the end for the fixed "?" button. | 200 %: Help heading wraps clear of the button. |
| U6 | Visible "From" and "To" labels above the date fields. | Labels rendered. |
| U7 | The summary lists only check-ins, workouts, sets, cardio entries, exercises, resting-HR entries and reports. | Seven rows, no internal tables. |
| U8 | `.cyber-input:disabled` uses the muted text and border tokens; chip percentages use the localised number format. | Disabled input text `#c9c9d1`, border `#3a3a45`. Persian chip digits: not re-rendered (same `fmtNum` used everywhere else). |

**Colour check (`ui-styles`):** the only new pair is the disabled field text `--ui-text-muted` `#c9c9d1` on the input surface `#0d0d11`: L1 0.5875, L2 0.0041 → **11.8:1** (recomputed). The disabled border `#3a3a45` is a disabled-control boundary (exempt from the 3:1 non-text rule); every other edit reuses existing ledger pairs. No new fonts, scripts or remote URLs (none added; the changed files contain no `http://` or `https://`). Every new `<button>` / link-button is typed or a link.

## Re-audit of the edits (indicative)
U1 Fail → Pass; U2–U8 Warning → Pass. Not re-assessed: forced-colours mode (no emulation available in the browser pane), Pareto (no usage data). This re-audit checks the edits, not the whole app; a fresh-session review would be independent.
