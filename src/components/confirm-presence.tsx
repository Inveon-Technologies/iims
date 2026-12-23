"use client";

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useEffect, useRef, useState } from "react";
import type { Confirmation } from "@/app/i/[slug]/attendance/actions";
import { usePhoneApp } from "@/lib/phone-app";
import type { PhoneLockOptions } from "@/lib/phone-lock";
import { Button, Card, Notice } from "./ui";

type Result = { error?: string; success?: string };
const PHOTO_SIZE = 480;

/** Where the phone is, or null when it cannot or may not say. */
const findLocation = () =>
  new Promise<Confirmation["location"]>((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: Math.round(coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
    );
    // The limit above starts only once the phone has allowed the question, and some phones never answer it.
    setTimeout(() => resolve(null), 30_000);
  });

/** The last step after scanning: a live selfie, or the fingerprint lock of the phone. */
export function ConfirmPresence({
  action,
  lock,
}: {
  action: (confirmation: Confirmation) => Promise<Result>;
  lock: PhoneLockOptions;
}) {
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>({});
  const video = useRef<HTMLVideoElement>(null);
  const app = usePhoneApp();
  // A fingerprint works only where it was set up: in our app, or in the browser.
  const isElsewhere = app ? Boolean(lock.known) : Boolean(lock.appKey);
  const isKnown = Boolean(lock.known ?? lock.appKey);

  useEffect(() => {
    if (video.current) video.current.srcObject = camera;
    return () => camera?.getTracks().forEach((track) => track.stop());
  }, [camera]);

  async function openCamera() {
    setResult({});
    try {
      setCamera(await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false }));
    } catch {
      setResult({ error: "The camera could not be opened. Allow it in the settings, or use your fingerprint." });
    }
  }

  async function send(proof: () => Promise<Omit<Confirmation, "location">>, problem: string) {
    setBusy(true);
    setResult({});
    let ready;
    try {
      ready = await proof();
    } catch {
      setResult({ error: problem });
      setBusy(false);
      return;
    }
    try {
      const outcome = await action({ ...ready, location: await findLocation() });
      setResult(outcome);
      if (outcome.success) setCamera(null);
    } catch {
      setResult({ error: "This could not be sent. Check your internet connection and try again." });
    }
    setBusy(false);
  }

  function takePhoto() {
    const source = video.current!;
    const side = Math.min(source.videoWidth, source.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PHOTO_SIZE;
    canvas
      .getContext("2d")!
      .drawImage(source, (source.videoWidth - side) / 2, (source.videoHeight - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
    return canvas.toDataURL("image/jpeg", 0.7).split(",")[1];
  }

  if (result.success) return <Notice tone="success">{result.success}</Notice>;
  return (
    <Card className="space-y-4">
      {result.error && <Notice tone="error">{result.error}</Notice>}
      {camera ? (
        <>
          <video ref={video} autoPlay playsInline muted className="mx-auto aspect-square w-full max-w-xs rounded-lg bg-stone-900 object-cover" />
          <Button
            className="w-full"
            disabled={busy}
            onClick={() => send(async () => ({ selfie: takePhoto() }), "The photo could not be taken. Try again.")}
          >
            {busy ? "Please wait…" : "Take photo and send"}
          </Button>
        </>
      ) : (
        <>
          <Button className="w-full" disabled={busy} onClick={openCamera}>Confirm with a selfie</Button>
          {!isElsewhere && <Button
            className="w-full"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              send(
                async () => {
                  if (app) return { app: await app.fingerprint({ challenge: lock.challenge, key: lock.appKey }) };
                  return lock.known
                    ? { known: await startAuthentication({ optionsJSON: lock.known }) }
                    : { setup: await startRegistration({ optionsJSON: lock.setup! }) };
                },
                isKnown
                  ? "The fingerprint was not confirmed. Use the phone you set up before, or confirm with a selfie."
                  : "The fingerprint lock could not be set up on this phone. Confirm with a selfie instead.",
              )
            }
          >
            {busy ? "Please wait…" : isKnown ? "Confirm with your fingerprint" : "Set up fingerprint on this phone"}
          </Button>}
          {isElsewhere && (
            <p className="text-sm text-stone-600">
              Your fingerprint is set up {app ? "in the browser of a phone" : "in the Inveon LMS app"}. Confirm with a selfie here, or ask
              your branch admin to allow a new phone.
            </p>
          )}
        </>
      )}
      <p className="text-sm text-stone-600">
        Your location is checked once, now. A selfie is seen only by your institute and is deleted after 30 days. Your
        fingerprint never leaves your phone.
      </p>
    </Card>
  );
}
