# UI/UX suite — working report

Mode: **Full** (stages 1–6). Stages 1–3 done at scaffold; stages 4–6 run after the screens exist (plan step 8).

### Brief
- Product and audience: an offline Android fitness tracker for the author and a few friends; adults who lift and/or do cardio, English or Persian speakers.
- Surface type: SaaS & Dashboard (daily data entry plus trend/report views), with Form & Wizard screens for onboarding, check-in and workout logging.
- The 3 tasks a user must complete: (1) log today's check-in in under a minute, (2) log a workout set-by-set with suggested loads, (3) read the monthly report and understand why a score is shown or withheld.
- Existing design system: none (new project). Tokens live in `src/theme/tokens.css`.
- Stack and constraints: React 19 + Vite, Capacitor Android WebView, fully offline (no remote fonts/scripts), RTL for Persian, touch-first (44–48 px targets), reduced-motion setting mirrors OS preference.
- Assumptions made: none beyond the confirmed plan.

### Style decision
- Style: `cyberpunk` (primary) / none (secondary). Named by the user.
- Why: user instruction; it suits the neon 3D hero. Disclosure: the product-fit table lists `cyberpunk` under **Avoid** for health/wellness ("alarming colour use; small low-contrast text") and its index risk is long reading in yellow on black.
- Risk and its `Requires` rule: medium; **never clip the focusable element** (cut corners drawn on pseudo-elements). Mitigation for the Avoid note: body copy uses `--ui-text-muted` (`#c9c9d1`, 11.78:1), yellow is reserved for headings, labels and primary actions; magenta is decor only; no flashing effects.
- Existing system handling: new base (`.theme-cyberpunk` on `<html>`).
- Match status: indexed; product-fit Avoid disclosed.

### Build manifest (stage 3, tokens only so far)
- Files created or changed: `src/theme/tokens.css`
- Tokens: pasted from `tokens-hightech.md`; **edit:** both font stacks gained `"Vazirmatn"` after the Latin face for Persian. Added app properties `--ui-cyan`, `--ui-magenta`, `--ui-surface-2`, `--ui-border-muted`, `--ui-cut`, `--ui-glow`.
- Colour pairs used: ledger rows `cyberpunk`, `D-cyber-card-text`, `D-cyber-btn-label`, `D-cyber-btn-hover`, `D-cyber-focus`. Recomputed: `#fcee09`/`#121218` 15.3:1; `#c9c9d1`/`#121218` 11.2:1; `#c9c9d1`/`#3a3a45` 7.3:1 (disabled button); `#ff0055`/`#0c0c0e` 4.4:1 → decor only; `#00f0ff`/`#0c0c0e` 13.9:1 (error text).
- Dependencies added: none. Fonts bundled with the user's agreement (2026-10-02): `public/fonts/` holds Rajdhani 500/600/700, Chakra Petch 400/600, Vazirmatn 400/600 as woff2 from Google Fonts, with the three OFL licence texts; `@font-face` in `tokens.css`, `font-display: swap`, no remote requests.
- Deviation from the catalog recipe: `<input>` elements are replaced elements and cannot carry the cut-corner pseudo-elements, so `.cyber-input` uses a real 1px `--ui-border` border and `--ui-surface` background instead (the recipe's cut corners remain on cards and buttons). Contrast unchanged (ledger `cyberpunk` role pairs).
- Rendered and checked in a browser: partially (desktop-width preview in EN and FA: onboarding, home, settings, check-in). Open: narrow width, 200% zoom, observed focus on every control, reduced motion.
