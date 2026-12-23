import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { SignOutButton } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { ButtonLink, Notice } from "@/components/ui";
import { getUser } from "@/lib/access";
import { findInvitation } from "@/lib/find-invitation";
import { roleLabels } from "@/lib/roles";
import { acceptInvitation } from "./actions";

export const metadata: Metadata = { title: "Invitation", robots: { index: false } };

const closed = {
  accepted: "This invitation has already been used. Sign in to open your institute.",
  revoked: "This invitation was cancelled or replaced by a newer one.",
  expired: "This invitation has expired. Ask your institute to send a new one.",
};

export default async function InvitationPage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const [invitation, user] = await Promise.all([findInvitation(token), getUser()]);

  if (!invitation || invitation.state !== "open") {
    return (
      <AuthShell title="Invitation not available">
        <Notice tone="error">
          {invitation && invitation.state !== "open"
            ? closed[invitation.state]
            : "This link is not correct. Check that you copied all of it."}
        </Notice>
        <ButtonLink href="/" className="mt-6">
          Continue
        </ButtonLink>
      </AuthShell>
    );
  }

  const next = encodeURIComponent(`/invite/${token}`);
  const email = encodeURIComponent(invitation.email);
  return (
    <AuthShell title={`Join ${invitation.instituteName}`}>
      <p className="mb-6">
        You are invited to join {invitation.branchName ? `the ${invitation.branchName} branch` : "all branches"} as a{" "}
        <strong>{roleLabels[invitation.role].toLowerCase()}</strong>.
      </p>
      {!user ? (
        <div className="flex gap-3">
          <ButtonLink href={`/sign-up?next=${next}&email=${email}`}>Create an account</ButtonLink>
          <ButtonLink href={`/sign-in?next=${next}`} variant="secondary">
            Sign in
          </ButtonLink>
        </div>
      ) : user.email.toLowerCase() !== invitation.email ? (
        <div className="space-y-4">
          <Notice tone="error">
            This invitation is for {invitation.email}, but you are signed in as {user.email}. Sign out, then open the
            link again.
          </Notice>
          <SignOutButton />
        </div>
      ) : (
        <ActionForm action={acceptInvitation.bind(null, token)} submit="Accept and join" />
      )}
    </AuthShell>
  );
}
