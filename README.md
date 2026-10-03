# Fitness Tracker

An offline fitness tracker: daily check-in, workout logger with progression suggestions, monthly strength / cardio-load / consistency reports, trends, and a 3D body model showing recent training. English and Persian (RTL), Gregorian or Jalali report calendar. No account and no server: everything is stored on the device.

The same code runs as an Android app (Capacitor + native SQLite) and as a plain web app (SQLite in the browser, saved to IndexedDB).

## Stack

React 19, TypeScript 5.9, Vite 8, react-router, Zustand, i18next, Recharts, three.js + react-three-fiber (3D body, GLB models in `public/models`), Capacitor 8 with `@capacitor-community/sqlite` (jeep-sqlite + sql.js in the browser). Exact versions are pinned in `package.json` and explained in `COMPAT.md`.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests (Vitest, real SQLite via sql.js)
npm run typecheck
npm run build        # production build into dist/
```

Dev-only helpers (browser console): `__db.query('SELECT …')`, `__seed(90)` to generate demo data. To pin "today", set `localStorage['ft:clockOverride'] = 'YYYY-MM-DD'`.

## Host the web version

`npm run build` makes a site that works at a domain root. To host it in a subfolder, build with a relative base:

```bash
npx vite build --base=./
```

Then upload the contents of `dist/` to any static host. Notes:

- It must be served over `http(s)://` (or `localhost`); opening `index.html` from the file system does not work (ES modules and a wasm file).
- Routing uses the URL hash, so no server rewrite rules are needed.
- Data lives in the visitor's browser (IndexedDB). Clearing site data erases it; Settings → Backup exports and imports a JSON file (optionally password-encrypted).
- The first start takes a few seconds while the SQLite engine hydrates. In a background tab it can wait until the tab is shown.

## Layout

```
src/domain/    scoring, e1RM, TRIMP, periods, progression (pure, unit-tested)
src/db/        SQLite schema, migrations, repositories, backup validation
src/features/  one folder per screen (checkin, workouts, report, trends, settings, …)
src/hero/      3D body (Body3D), GLB contract, muscle-chip fallback
src/platform/  clock, notifications, files, backup, crypto
src/i18n/      en.json, fa.json
tools/         build_body.py (Blender script that generates the GLB models)
docs/          PLAN.md (design + rules), PLAN-REVIEW-LOG.md, ui-report.md, RELEASE.md, DEVICE-CHECKLIST.md
android/       Capacitor Android project
```

Start with `docs/PLAN.md` for what each score means and why. The Android release process (signing, keystore) is in `docs/RELEASE.md`; no keys or passwords are in this repository.
