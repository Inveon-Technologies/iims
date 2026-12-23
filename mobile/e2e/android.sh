#!/usr/bin/env bash
# Tries the app on a running Android emulator. The site must be running. Run from the main folder.
set -euxo pipefail
app=com.inveontechnologies.lms
adb reverse tcp:3100 tcp:3100
adb install mobile/android/app/build/outputs/apk/release/app-release.apk
mkdir -p screens && cd screens
trap 'adb exec-out screencap -p > last.png; adb logcat -d -t 2000 > logcat.txt' EXIT
maestro test ../mobile/e2e/sign-in.yaml
# What the camera of a phone does with the code at the reception.
for permission in CAMERA ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do adb shell pm grant $app android.permission.$permission; done
adb emu geo fix 73.85 18.52
adb shell am start -W -n $app/.MainActivity -a android.intent.action.VIEW -d "$(bash /tmp/scan.sh)"
maestro test ../mobile/e2e/selfie.yaml
