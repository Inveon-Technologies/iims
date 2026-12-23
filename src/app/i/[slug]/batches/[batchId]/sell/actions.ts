"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { batches, courseSales } from "@/db/schema";
import { requireId, requireManager } from "@/lib/access";
import { courseSaleForm, formValues, invalid, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

export async function saveSale(slug: string, batchId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  requireId(batchId);
  const values = formValues(form);
  const parsed = courseSaleForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { price, places, details } = parsed.data;
  const row = { pricePaise: price, places, details };
  try {
    const found = await asUser(user.id, async (tx) => {
      const [batch] = await tx.select({ branchId: batches.branchId }).from(batches).where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
      if (!batch) return false;
      await tx
        .insert(courseSales)
        .values({ ...row, batchId, branchId: batch.branchId, instituteId: institute.id })
        .onConflictDoUpdate({ target: courseSales.batchId, set: { ...row, updatedAt: new Date() } });
      return true;
    });
    if (!found) return { error: "This batch was not found.", values };
  } catch (error) {
    return rejected(error, values);
  }
  revalidatePath(`/i/${slug}/batches/${batchId}/sell`);
  return { success: "Saved." };
}

export async function setSaleActive(slug: string, id: string, isActive: boolean) {
  const { user, institute } = await requireManager(slug);
  requireId(id);
  await asUser(user.id, (tx) =>
    tx.update(courseSales).set({ isActive: isActive === true, updatedAt: new Date() }).where(and(eq(courseSales.id, id), eq(courseSales.instituteId, institute.id))),
  );
  revalidatePath(`/i/${slug}/batches`, "layout");
}
