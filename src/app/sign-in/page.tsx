import type { Metadata } from "next";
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
      <SignInForm next={target} google={Boolean(env().GOOGLE_CLIENT_ID) && !(await inApp())} />
    </AuthShell>
  );
}
