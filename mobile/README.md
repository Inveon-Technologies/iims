# IIMS for Android and iPhone

One app for both, made with Expo (React Native). It shows the site of IIMS (Inveon Institute Management System) and adds what a browser cannot do well:

- a scanner for attendance codes, and attendance with the phone's own fingerprint or face lock
- notifications about fees, missed classes and calls to make
- links from emails that open in the app
- payment pages in a browser sheet, where UPI apps work, and Zoom, WhatsApp and phone numbers in their own apps
- printing and saving receipts, salary slips and certificates, and a clear screen when there is no internet

Most changes to the site need no new app. A new app is needed only when something in this folder changes.

## Give teachers and students the Android app, without the Play Store

GitHub builds one app for everybody and the site's page `/app` offers it for download, with the steps to install it.
Set this up once, when the site is online:

1. In GitHub, open Settings, **Secrets and variables**, Actions, **Variables**. Add `SITE_URL` with the address of the
   site, such as `https://iims.example.com`.
2. Run `mobile/create-signing-key.sh` on the server. It makes the signing key and shows the commands that send it
   to GitHub as the secret `APP_SIGNING_KEY`. The key itself never shows on the screen. Keep a copy of the file
   `mobile/signing-key.txt` somewhere safe outside the server, and never paste it anywhere.
3. The last of those commands starts the build. You can also open **Actions**, **Android app (APK)**, **Run workflow**. After about ten minutes, the app is on `/app`.

From then on, each change to this folder that reaches `main` publishes a new version by itself. People download it again
from the same page and stay signed in. If the address of the site changes, change `SITE_URL` and run the workflow again.

- Notifications also need Expo and Firebase, see below. Then add the variable `EXPO_PROJECT_ID` and the secret
  `GOOGLE_SERVICES_JSON`, which holds the whole text of that file.
- Google is starting to check who makes the apps that are installed outside the Play Store. It began in four countries in
  September 2026 and goes worldwide from 2027. Register the company and this app in the
  [Android Developer Console](https://developer.android.com/developer-verification) before then, or installing gets hard.
- The Play Store version may have another key. Someone who changes to it then removes this app first.

## Try a test version

Each pull request that changes this folder builds an Android app. Open the **Phone app** check on GitHub,
download `iims-android-test`, and open the file on an Android phone. It asks for the address of your site,
which must be online with `https`. The test version cannot be put in the stores and gets no notifications.

For an iPhone, a test version needs the Apple account below, because Apple allows no other way.

## Before the stores

You need the site online at its final address, because it is built into the app, and these accounts:

| Account | Cost | What for |
| --- | --- | --- |
| [Expo](https://expo.dev/signup) | Free to start | Builds the app and sends the notifications |
| [Google Play Console](https://play.google.com/console/signup) | One-time fee | Android |
| [Apple Developer Program](https://developer.apple.com/programs/enroll/) | Yearly fee | iPhone |
| [Firebase](https://console.firebase.google.com/) | Free | Notifications on Android |

Open the Apple and Google accounts in the company's name. Both then ask for its D-U-N-S number.

## Make the version for the stores

Run these in this folder, on any computer with Node.js 22. An iPhone app does not need a Mac this way.

1. `npm install`, then `npx eas-cli@latest login`.
2. Create a project on expo.dev. Put its ID and the site's address in `app-settings.json`:
   `{ "siteUrl": "https://iims.example.com", "expoProjectId": "..." }`
3. In Firebase, add an Android app with the package `com.inveontechnologies.iims`. Save its `google-services.json`
   on expo.dev as a file variable named `GOOGLE_SERVICES_JSON`, for the production environment. In Firebase, make a service
   account key and upload it with `npx eas-cli@latest credentials`, under Android, push notifications.
4. `npx eas-cli@latest build --platform all --profile production`. Let it create the signing keys. It asks for the
   Apple login and sets up iPhone notifications too.
5. Tell the site which app is its own, in `/opt/iims/deploy/.env`, then run the install line again:
   - `APPLE_TEAM_ID`: on developer.apple.com, under Membership.
   - `ANDROID_CERTIFICATES`: the SHA-256 fingerprint in Play Console, under App signing.
6. `npx eas-cli@latest submit --platform all`, then fill in the store pages.

The stores also ask for a privacy policy on the web, a test login for their reviewers, and the page where people
delete their account, which is `/account` on the site.

**The package name `com.inveontechnologies.iims` can never change after the first release.**

## What Apple may ask

Apple refuses apps that are only a website. The scanner, the fingerprint lock and the notifications are there for the
people who use it every day, and the notes for the reviewer should name them and explain how to try them. The app sells
no subscriptions and no online courses, because Apple and Google want their own payment system for those.

## Work on it

`npx expo run:android` or `npx expo run:ios` starts it on an emulator. `npm run typecheck` and `npm test` check it.
On GitHub, the app is also built and used on an Android emulator and an iPhone simulator, with the flows in `e2e/`.
Camera, fingerprint and notifications must be tried on real phones before a release.
