# On-device checklist (debug APK)

APK: `android/app/build/outputs/apk/debug/app-debug.apk` (built from the commit noted in `docs/PLAN-REVIEW-LOG.md`, "Build phase").

Install with the phone connected and USB debugging on:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Or copy the file to the phone and open it (allow "install unknown apps" for your file manager).

Tick each row and note anything different from the expected result. Rows 4–7 and 8 are the checks the plan lists as device-only (nothing in the test suite covers them).

| # | Do | Expect |
|---|---|---|
| 1 | Turn on airplane mode, then open the app | Onboarding appears with the yellow headline font; no blank screen, no spinner stuck on "Loading…" |
| 2 | Pick فارسی, fill the form, tap شروع | Home opens in Persian, right-to-left, Persian digits in the check-in card |
| 3 | Finish or skip the tutorial, then force-stop the app and reopen | Tutorial does not come back; profile is still there |
| 4 | Settings → reminders on, time = 3 minutes from now | Android asks for notification permission once (allow); **no** "Alarms & reminders" settings page opens |
| 5 | Wait past the time with the screen off | A "Daily check-in" notification arrives; tapping it opens the check-in. Delivery is best-effort (Android may batch it while the phone is idle): **write down the observed delay**; there is no pass/fail deadline. If nothing has arrived by the next time you open the app, note it as non-delivery to investigate (not a timing failure) |
| 6 | Complete today's check-in (all six fields), set the time 3 minutes ahead again | No reminder arrives (today is complete) |
| 7 | Set a reminder for tomorrow's time, reboot the phone **before** that time, wait past it | The reminder still arrives. (Known limit, documented in Settings: if the phone is **off across** the reminder time, that day's reminder is skipped and never repeated; later days are unaffected.) |
| 8 | Home with 3D view, rotate the body by dragging; leave it for 30 s | Smooth rotation; no overheating warning; if it stutters badly it should switch to the muscle list by itself (a "3D view" button then offers a retry) — note whether that happened |
| 9 | Settings → Reduce motion on → Home; also try the Android "Remove animations" accessibility setting with the app setting off | Auto-rotation and effects stop in both cases; the body still renders |
| 10 | Scroll the body off screen, then back | Rotation pauses while it is off screen (no battery drain) and resumes when it is back |
| 11 | Workouts → start, add an exercise created on the fly, log 2 sets, type a value and tap Finish within a second | "Workout saved…" message on the list; the workout in History shows the value you typed last |
| 12 | In a set, type 5.5 reps | The field is outlined as invalid and the value is not saved (whole numbers only); 5 saves |
| 13 | Log a cardio entry with an average HR above 220 − your age | A note says it is above your estimated max; the monthly report later shows the flagged count |
| 14 | Settings → Export (no password), then Share → send to yourself | A `.json` file arrives; Export again **with** a password → `.enc.json` |
| 15 | Settings → Import → pick the plain file → Replace all data | App returns to Home; data unchanged (same workouts); try the `.enc.json` with the wrong password → "Wrong password", nothing changes |
| 16 | Repeat a workout, then Export and Import that file | Import succeeds and the repeated workout still says "repeated from…" |
| 17 | Uninstall, reinstall the same APK, Import the plain file | Everything is back |
| 18 | Deny notification permission in Android settings, open Settings in the app | A message says notifications are blocked |

Also note: phone model, Android version, and roughly how long the 3D view took to appear the first time.
