import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { ButtonLink, Notice } from "@/components/ui";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  return (
    <AuthShell title="Choose a new password">
      {typeof token === "string" ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div className="space-y-4">
          <Notice tone="error">This link has expired or was already used.</Notice>
          <ButtonLink href="/forgot-password">Get a new link</ButtonLink>
        </div>
      )}
    </AuthShell>
  );
}
