import { existsSync } from "node:fs";
import type { ExpoConfig } from "expo/config";
import settings from "./app-settings.json";

// Never change this id after the app is in a store: a new id is a new app.
const APP_ID = "com.inveontechnologies.iims";
const PINE = "#0a3431";
/** The same list as src/lib/app-links.ts of the website. */
const APP_PATHS = ["/i/", "/invite/", "/reset-password", "/api/auth/"];

const siteUrl = (process.env.SITE_URL ?? settings.siteUrl).replace(/\/+$/, "");
const expoProjectId = process.env.EXPO_PROJECT_ID ?? settings.expoProjectId;
// Only for automatic tests, which have no https certificate.
const allowHttp = process.env.ALLOW_HTTP === "yes";

// A test version may ask for the address. A version for the stores must know it.
if (process.env.EAS_BUILD_PROFILE === "production" && !(siteUrl.startsWith("https://") && expoProjectId)) {
  throw new Error("Fill in siteUrl and expoProjectId in mobile/app-settings.json first.");
}
const host = siteUrl ? new URL(siteUrl).hostname : null;
const purpose = {
  camera: "The camera scans the attendance code, takes your attendance selfie and photographs your work.",
  location: "Your location is checked once when you mark attendance, to see that you are at the branch.",
  face: "Face ID confirms that it is you when you mark attendance.",
};

const config: ExpoConfig = {
  name: "IIMS",
  slug: "iims",
  scheme: "iims",
  version: "1.0.0",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  backgroundColor: "#f3f7f5",
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: true,
    associatedDomains: host ? [`applinks:${host}`] : [],
    infoPlist: { NSLocationWhenInUseUsageDescription: purpose.location, ITSAppUsesNonExemptEncryption: false },
  },
  android: {
    package: APP_ID,
    // For the file that people download from the site. Expo counts by itself for the stores.
    versionCode: Number(process.env.APP_BUILD ?? 1),
    permissions: ["android.permission.CAMERA", "android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"],
    // Only the developer menu needs this one.
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW"],
    adaptiveIcon: { backgroundColor: PINE, foregroundImage: "./assets/icon-front.png", monochromeImage: "./assets/icon-front.png" },
    // From Firebase. Without it the app works, but gets no notifications on Android.
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? (existsSync("./google-services.json") ? "./google-services.json" : undefined),
    intentFilters: host
      ? [
          {
            action: "VIEW", autoVerify: true, category: ["BROWSABLE", "DEFAULT"],
            data: APP_PATHS.map((pathPrefix) => ({ scheme: "https", host, pathPrefix })),
          },
        ]
      : [],
  },
  plugins: [
    ["expo-splash-screen", { image: "./assets/splash.png", imageWidth: 140, backgroundColor: PINE }],
    ["expo-camera", { cameraPermission: purpose.camera, microphonePermission: false, recordAudioAndroid: false }],
    ["expo-secure-store", { faceIDPermission: purpose.face }],
    ["expo-notifications", { icon: "./assets/notification.png", color: "#0f766e", defaultChannel: "reminders", mode: "production" }],
    ["expo-build-properties", { android: { usesCleartextTraffic: allowHttp } }],
    "expo-sharing",
    "expo-web-browser",
  ],
  extra: { siteUrl, allowHttp, eas: expoProjectId ? { projectId: expoProjectId } : undefined },
};
export default config;
