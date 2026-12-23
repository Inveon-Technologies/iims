#!/usr/bin/env bash
# Tries the app on an iPhone simulator, which has no camera. The site must be running. Run from the main folder.
set -euxo pipefail
phone=$(xcrun simctl list devices available --json | node -pe 'Object.entries(JSON.parse(fs.readFileSync(0)).devices).filter(([os]) => os.includes("iOS")).flatMap(([, list]) => list).findLast(({ name }) => /^iPhone/.test(name)).udid')
xcrun simctl boot "$phone"
xcrun simctl bootstatus "$phone"
xcrun simctl install "$phone" mobile/ios/build/Build/Products/Release-iphonesimulator/InveonLMS.app
mkdir -p screens && cd screens
trap 'xcrun simctl io "$phone" screenshot last.png; maestro --device "$phone" hierarchy | grep -E "\"(text|accessibilityText)\" : \".+\""; ../mobile/e2e/show-screens.sh' EXIT
maestro --device "$phone" test ../mobile/e2e/sign-in.yaml
