"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { institutes } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { formValues, instituteForm, invalid, type FormState } from "@/lib/forms";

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
