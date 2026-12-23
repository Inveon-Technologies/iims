import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { getUser } from "@/lib/access";
import { env } from "@/lib/env";
import { inApp } from "@/lib/in-app";
import { safePath } from "@/lib/paths";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next, email } = await searchParams;
  const target = safePath(next);
  if (await getUser()) redirect(target);
  return (
    <AuthShell title="Create an account">
      <SignUpForm
        next={target}
        email={typeof email === "string" ? email : undefined}
        google={Boolean(env().GOOGLE_CLIENT_ID) && !(await inApp())}
      />
    </AuthShell>
  );
}
