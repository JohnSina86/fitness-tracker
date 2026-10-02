# Pinned toolchain

All versions are exact (no `^`). Change them together, then re-run `npm test`, `npm run build` and a device build.

| Layer | Package | Version | Why this one |
|---|---|---|---|
| UI | react / react-dom | 19.3.0 | Required by @react-three/fiber 9 (`>=19 <19.4`) |
| Build | vite | 8.3.2 | Needs Node ≥ 20.19 (Node 22.13 present) |
| Build | @vitejs/plugin-react | 6.1.1 | Vite 8 line |
| Types | typescript | 5.9.3 | Last 5.x; TS 7 (Go) is too new to risk here |
| Test | vitest | 5.0.3 | Peer `vite ^8` |
| 3D | three / @types/three | 0.186.1 / 0.186.0 | |
| 3D | @react-three/fiber | 9.8.1 | React 19 line |
| 3D | @react-three/drei | 10.7.9 | Peer fiber ^9, react ^19 |
| 3D | @react-three/postprocessing / postprocessing | 3.1.3 / 6.39.5 | Peer fiber ≥9.7, postprocessing ^6.36 |
| Native | @capacitor/core, cli, android | 8.5.2 | Capacitor 8 → **JDK 21**, compileSdk 36 |
| Native | @capacitor-community/sqlite | 8.1.1 | Peer core ≥8 |
| Native | jeep-sqlite / sql.js | 2.8.0 / **1.11.0** | Browser dev + unit tests. jeep-sqlite's bundled glue was built against sql.js 1.11; a newer wasm fails with `LinkError`. `public/assets/sql-wasm.wasm` must be copied from this exact version |
| Native | @capacitor/local-notifications | 8.3.1 | |
| Native | @capacitor/filesystem | 8.1.3 | |
| Native | @capacitor/share | 8.0.2 | |
| Native | @capawesome/capacitor-file-picker | 8.1.0 | Peer core ≥8 |
| Dates | date-fns / date-fns-jalali | 4.4.0 / 4.4.0-0 | date-fns-jalali only publishes `-0` suffixed builds; that is their stable |
| i18n | i18next / react-i18next | 26.4.2 / 17.0.15 | |
| Charts | recharts | 3.10.1 | |
| State | zustand | 5.0.15 | UI state only; SQLite is the source of truth |
| Router | react-router | 8.4.0 | |

## Machine prerequisites (verified 2026-10-02)

- Node 22.13.1, npm 11.3.0
- Android Studio JBR: OpenJDK 21.0.10 at `C:\Program Files\Android\Android Studio\jbr` (`java` is **not** on PATH; set `JAVA_HOME` to the JBR before Gradle)
- Android SDK at `%LOCALAPPDATA%\Android\Sdk`: platforms 34/35/36.1, build-tools up to 37.0.0, platform-tools, emulator
- AVD: `Medium_Phone_API_35`

## Build

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
npm run build
npx cap sync android
.\android\gradlew.bat -p android assembleDebug
```
