import type { Metadata } from "next";
import { ActionForm, FormField } from "@/components/action-form";
import { SignOutButton } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { PhoneNotifications } from "@/components/phone-notifications";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/access";
import { deleteAccount } from "./actions";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <AuthShell title="My account">
      <PhoneNotifications always />
      <p className="font-semibold">{user.name}</p>
      <p className="break-words text-stone-700">{user.email}</p>
      <div className="mt-6 flex items-center justify-between gap-3">
        <ButtonLink href="/" variant="secondary">Your institutes</ButtonLink>
        <SignOutButton />
      </div>
      <details className="mt-10 border-t border-stone-300 pt-4">
        <summary className="min-h-11 cursor-pointer font-semibold">Delete my account</summary>
        <div className="mt-3 space-y-4">
          <p>
            This happens at once and cannot be undone. Your login, name, email, selfies and fingerprint setup are deleted, and you lose
            access to every institute.
          </p>
          <p>
            Your institutes keep their own records: the admission form, fees and receipts, attendance, marks, certificates and
            handed-in work. Ask the institute if you want these removed too.
          </p>
          <ActionForm action={deleteAccount} submit="Delete my account now" variant="secondary">
            <FormField label="Type your email to confirm" name="email" type="email" autoComplete="off" required />
          </ActionForm>
        </div>
      </details>
    </AuthShell>
  );
}
