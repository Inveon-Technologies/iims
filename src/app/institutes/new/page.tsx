import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, FormField } from "@/components/action-form";
import { AuthShell } from "@/components/auth-shell";
import { requireUser } from "@/lib/access";
import { inApp } from "@/lib/in-app";
import { createInstitute } from "./actions";

export const metadata: Metadata = { title: "Create an institute" };

export default async function NewInstitutePage() {
  await requireUser();
  if (await inApp()) redirect("/");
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
