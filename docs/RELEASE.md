# Release signing

The release APK is signed with a keystore that **you** create and keep. Nothing
about it (file, alias, passwords) is committed: `.gitignore` excludes
`*.keystore`, `*.jks` and `keystore.properties`, and the build reads them only
from the untracked `android/keystore.properties`.

## Current keystore (created 2026-10-02)

Created by the coding agent with the owner's explicit approval, using a random 32-character
password that was never printed. It lives in two places only, both outside version control:

- the keystore: `C:\Users\sina8\keystores\fitness-tracker.jks` (alias `fitness`, RSA 4096, CN=Fitness Tracker, valid 10000 days)
- the password: inside the untracked `android/keystore.properties`

**Back up both files together** (for example to a password manager or an encrypted drive).
Losing either means no update can ever be installed over the released app; it would have to be
uninstalled (losing its data unless exported first). Steps 1–2 below describe how it was made,
for a future machine or a new key.

## 1. Create the keystore once (you run this; the passwords are yours alone)

Run in a terminal with the Android Studio JDK on the path (same `JAVA_HOME` as
in `COMPAT.md`). Store the file **outside the repository** and back it up:
losing it means you cannot update the installed app, only reinstall it.

PowerShell (the project's shell):

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\keystores" | Out-Null
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v -keystore "$env:USERPROFILE\keystores\fitness-tracker.jks" -alias fitness -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Fitness Tracker"
```

The same in cmd.exe: `mkdir "%USERPROFILE%\keystores"` then the `keytool` line with `%USERPROFILE%` in place of `$env:USERPROFILE`.

`keytool` prompts for the keystore password and the key password (press Enter
at the key-password prompt to reuse the keystore password). Use a password you
will not forget; there is no recovery.

## 2. Point the build at it

Create `android/keystore.properties` (untracked) with your own values:

```properties
storeFile=C:/Users/<you>/keystores/fitness-tracker.jks
storePassword=<keystore password>
keyAlias=fitness
keyPassword=<key password>
```

Use forward slashes or doubled backslashes in `storeFile`. Do not paste this
file or its contents into chat, commits or screenshots.

## 3. Build the signed release

```bash
npm run build && npx cap sync android && .\android\gradlew.bat -p android assembleRelease
```

Output: `android/app/build/outputs/apk/release/app-release.apk`.

If `android/keystore.properties` is missing, `assembleRelease` still builds but
produces an **unsigned** APK that Android refuses to install; `assembleDebug`
is unaffected either way.

## 4. Every release

- Increase `versionCode` (and `versionName`) in `android/app/build.gradle`
  before building; Android only installs an update with a higher `versionCode`.
- Install the new APK over the old one on a phone with real data and check the
  data is intact (the plan's "upgrade-in-place" check).
- Friends who installed a **debug** APK must uninstall it first: debug and
  release builds are signed with different keys and cannot update each other.
  Export a backup in the app before uninstalling, import it afterwards.
