"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { branches, institutes, taxSettings } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { formValues, instituteForm, invalid, safetyForm, taxForm, type FormState } from "@/lib/forms";

export async function updateInstitute(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = instituteForm.safeParse({ ...values, workingDays: form.getAll("workingDays") });
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, (tx) =>
    tx
      .update(institutes)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(institutes.id, institute.id)),
  );
  revalidatePath(`/i/${slug}`, "layout");
  return { success: "Settings saved." };
}

export async function saveSafety(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = safetyForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, (tx) => tx.update(institutes).set({ ...parsed.data, updatedAt: new Date() }).where(eq(institutes.id, institute.id)));
  revalidatePath(`/i/${slug}`, "layout");
  return { success: "Saved. The number of devices counts from each student's next sign-in." };
}

export async function saveTax(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = taxForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { settings, numbers } = parsed.data;
  await asUser(user.id, async (tx) => {
    await tx
      .insert(taxSettings)
      .values({ ...settings, instituteId: institute.id })
      .onConflictDoUpdate({ target: taxSettings.instituteId, set: { ...settings, updatedAt: new Date() } });
    for (const { branchId, gstin } of numbers) {
      await tx.update(branches).set({ gstin, updatedAt: new Date() }).where(and(eq(branches.id, branchId), eq(branches.instituteId, institute.id)));
    }
  });
  revalidatePath(`/i/${slug}`, "layout");
  return { success: settings.isOn ? "Saved. New receipts show GST from now on." : "Saved. New receipts do not show GST." };
}
