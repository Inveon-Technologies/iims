import type { Metadata } from "next";
import { ActionForm, FormField } from "@/components/action-form";
import { AuthShell } from "@/components/auth-shell";
import { requireUser } from "@/lib/access";
import { createInstitute } from "./actions";

export const metadata: Metadata = { title: "Create an institute" };

export default async function NewInstitutePage() {
  await requireUser();
  return (
    <AuthShell title="Create an institute">
      <ActionForm action={createInstitute} submit="Create institute">
        <FormField
          label="Institute name"
          name="name"
          autoComplete="organization"
          required
          maxLength={120}
          hint="You will be its owner. Next, you will add your first branch."
        />
      </ActionForm>
    </AuthShell>
  );
}
