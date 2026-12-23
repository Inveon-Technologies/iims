"use client";

import { useEffect, useState } from "react";
import { forgetPushDevice, savePushDevice } from "@/app/account/actions";
import { phoneApp, usePhoneApp, type NotificationState } from "@/lib/phone-app";
import { Button, Notice } from "./ui";

const SAVED = "saved-phone";
const LATER = "notifications-later";

/** Tells the server where to send this person's notifications. Once each time the app opens is enough. */
async function save({ token }: NotificationState) {
  const app = phoneApp();
  if (!app || !token || sessionStorage.getItem(SAVED) === token) return;
  await savePushDevice(token, app.platform);
  sessionStorage.setItem(SAVED, token);
}

/** Before signing out, so that the next person on this phone does not get these messages. */
export async function stopNotifications() {
  sessionStorage.removeItem(SAVED);
  try {
    const state = await phoneApp()?.notifications({ ask: false });
    if (state?.token) await forgetPushDevice(state.token);
  } catch {
    // Signing out matters more, and must also work without a connection to the notification service.
  }
}

/** Only in the phone app: offers to turn on notifications. `always` also shows it after "Not now". */
export function PhoneNotifications({ always = false }: { always?: boolean }) {
  const app = usePhoneApp();
  const [permission, setPermission] = useState<NotificationState["permission"]>();
  const [isLater, setIsLater] = useState(false);

  useEffect(() => {
    if (!app) return;
    app.notifications({ ask: false }).then(
      (state) => {
        setIsLater(localStorage.getItem(LATER) === "yes");
        setPermission(state.permission);
        return save(state);
      },
    ).catch(() => {});
  }, [app]);

  if (!app || !permission || permission === "granted" || (!always && (isLater || permission === "denied"))) return null;
  return (
    <div className="mb-6 print:hidden">
      <Notice tone="info">
        <p>Get reminders about fees and missed classes on this phone.</p>
        <div className="mt-3 flex flex-wrap gap-3">
          {permission === "denied" ? (
            <Button type="button" onClick={() => app.openSettings()}>Open the phone&apos;s settings</Button>
          ) : (
            <Button
              type="button"
              onClick={async () => {
                const state = await app.notifications({ ask: true });
                setPermission(state.permission);
                await save(state);
              }}
            >
              Turn on notifications
            </Button>
          )}
          {!always && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                localStorage.setItem(LATER, "yes");
                setIsLater(true);
              }}
            >
              Not now
            </Button>
          )}
        </div>
      </Notice>
    </div>
  );
}
