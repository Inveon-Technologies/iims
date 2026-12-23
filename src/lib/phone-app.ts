"use client";

import { useSyncExternalStore } from "react";
import type { AppSignature } from "./phone-lock";

export type NotificationState = { permission: "granted" | "denied" | "undetermined"; token?: string };

/** What our Android and iPhone app offers to the pages it shows. mobile/src/page-script.ts puts it there. */
export type PhoneApp = {
  platform: "android" | "ios";
  /** Opens the camera, and then the page of the scanned code. */
  scan(): Promise<void>;
  /** Asks for the finger, and signs with a key that stays on the phone. Makes that key when none is named. */
  fingerprint(request: { challenge: string; key?: string }): Promise<AppSignature>;
  notifications(request: { ask: boolean }): Promise<NotificationState>;
  print(html: string): Promise<void>;
  openSettings(): Promise<void>;
};

declare global {
  interface Window {
    InveonApp?: PhoneApp;
  }
}

export const phoneApp = () => (typeof window === "undefined" ? null : (window.InveonApp ?? null));

const never = () => () => {};
/** The app around this page, or null in a browser and while the page is still loading. */
export const usePhoneApp = () => useSyncExternalStore(never, phoneApp, () => null);

/** This page as one file with its styles inside, because an app cannot print what it shows. */
export function pageForPrinting() {
  const styles = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join("\n");
  const body = document.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll("script").forEach((script) => script.remove());
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><base href="${location.origin}/"><style>${styles}</style></head>${body.outerHTML}</html>`;
}
