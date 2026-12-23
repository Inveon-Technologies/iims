import type { Metadata } from "next";
import { Download } from "lucide-react";
import { renderSVG } from "uqr";
import { AuthShell } from "@/components/auth-shell";
import { ButtonLink, Notice } from "@/components/ui";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Get the Android app" };

/** False only when the file is surely not there. A slow answer must not hide the button. */
async function isPublished(url: string) {
  try {
    const { status } = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(3_000), next: { revalidate: 300 } });
    return status !== 404;
  } catch {
    return true;
  }
}

/** Where teachers and students install the app from, without the Play Store. */
export default async function AppPage() {
  const { ANDROID_APP_URL, APP_URL } = env();
  const isReady = await isPublished(ANDROID_APP_URL);
  return (
    <AuthShell title="Get the Android app">
      <p className="mb-6 text-stone-700">One app for teachers and students. Sign in with the same email and password as on this site.</p>
      {isReady ? (
        <>
          <ButtonLink href={ANDROID_APP_URL} className="min-h-12 w-full text-base!"><Download aria-hidden className="size-5" /> Download the app</ButtonLink>
          <ol className="mt-6 list-decimal space-y-3 pl-5 text-stone-700">
            <li>Open this page on your Android phone and tap the button above.</li>
            <li>Open the file <strong>iims.apk</strong> when it has arrived.</li>
            <li>If the phone asks, allow your browser to install apps, then go back and tap Install.</li>
          </ol>
          <p className="mt-4 text-sm text-stone-600">
            Your phone may say that it does not know this app, because it does not come from the Play Store. Install it only from this
            page. For a new version, download it here again. You stay signed in.
          </p>
        </>
      ) : (
        <Notice tone="info">The app is not ready yet. Until then, everything works in the browser of your phone too.</Notice>
      )}
      <div className="mt-8 hidden items-center gap-4 lg:flex">
        <div
          role="img"
          aria-label="QR code for this page"
          className="w-32 shrink-0"
          // The code is drawn from our own address, so it holds nothing typed by anyone.
          dangerouslySetInnerHTML={{ __html: renderSVG(`${APP_URL}/app`, { border: 1 }) }}
        />
        <p className="text-stone-700">On a computer? Scan this with your phone.</p>
      </div>
      <p className="mt-8 text-sm text-stone-600">On an iPhone, use this site in Safari. The iPhone app needs the App Store and is not out yet.</p>
    </AuthShell>
  );
}
