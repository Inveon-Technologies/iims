#!/usr/bin/env bash
# Tries the app on a running Android emulator. The site must be running. Run from the main folder.
set -euxo pipefail
app=com.inveontechnologies.iims
# The home screen of a slow emulator stops responding, and a window about that covers our app. The test does not need it.
adb shell settings put global hide_error_dialogs 1
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher
adb reverse tcp:3100 tcp:3100
adb install mobile/android/app/build/outputs/apk/release/app-release.apk
mkdir -p screens && cd screens
trap 'adb exec-out screencap -p > last.png; maestro hierarchy | grep -E "\"(text|accessibilityText)\" : \".+\""; adb logcat -d | grep -E " chromium|ReactNativeJS|AndroidRuntime|eolocation" | tail -60; ../mobile/e2e/show-screens.sh' EXIT
maestro test ../mobile/e2e/sign-in.yaml
# What the camera of a phone does with the code at the reception.
for permission in CAMERA ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do adb shell pm grant $app android.permission.$permission; done
# A real phone finds its place again and again, not once.
(while adb emu geo fix 73.85 18.52 > /dev/null; do sleep 1; done) &
adb shell am start -W -n $app/.MainActivity -a android.intent.action.VIEW -d "$(bash /tmp/scan.sh)"
maestro test ../mobile/e2e/selfie.yaml
database=$(cat ../test-results-mail/database-url)
[ "$(psql "$database" -Atc "select round(latitude::numeric, 2), method from staff_punches")" = "18.52|selfie" ]
