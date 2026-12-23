import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { Notice } from "@/components/ui";
import { getUser } from "@/lib/access";
import { env } from "@/lib/env";
import { inApp } from "@/lib/in-app";
import { safePath } from "@/lib/paths";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, reset, deleted } = await searchParams;
  const target = safePath(next);
  const isApp = await inApp();
  if (await getUser()) redirect(target);
  return (
    <AuthShell title="Sign in">
      {reset && (
        <div className="mb-4">
          <Notice tone="success">Your new password is saved. Sign in to continue.</Notice>
        </div>
      )}
      {deleted && (
        <div className="mb-4">
          <Notice tone="success">Your account is deleted.</Notice>
        </div>
      )}
      <SignInForm next={target} google={Boolean(env().GOOGLE_CLIENT_ID) && !isApp} />
      {!isApp && <Link href="/app" className="mt-4 inline-flex min-h-11 items-center self-start text-sm text-stone-700 underline">Get the Android app</Link>}
    </AuthShell>
  );
}
