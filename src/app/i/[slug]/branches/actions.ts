"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { branches } from "@/db/schema";
import { requireManager, requireOwner } from "@/lib/access";
import { branchForm, formValues, invalid, type FormState } from "@/lib/forms";

function codeTaken(error: unknown, values: Record<string, string>): FormState {
  if (databaseError(error)?.constraint !== "branches_institute_id_code_key") throw error;
  return {
    error: "Check the highlighted fields.",
    fields: { code: "Another branch already uses this code." },
    values,
  };
}

export async function createBranch(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = branchForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, (tx) => tx.insert(branches).values({ ...parsed.data, instituteId: institute.id }));
  } catch (error) {
    return codeTaken(error, values);
  }
  redirect(`/i/${slug}/branches`);
}

export async function updateBranch(
  slug: string,
  branchId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  const values = formValues(form);
  const parsed = branchForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    const { rowCount } = await asUser(user.id, (tx) =>
      tx
        .update(branches)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(branches.id, branchId), eq(branches.instituteId, institute.id))),
    );
    if (!rowCount) return { error: "You cannot change this branch.", values };
  } catch (error) {
    return codeTaken(error, values);
  }
  revalidatePath(`/i/${slug}`, "layout");
  return { success: "Branch saved." };
}

export async function setBranchActive(slug: string, branchId: string, isActive: boolean) {
  const { user, institute } = await requireOwner(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(branches)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(branches.id, branchId), eq(branches.instituteId, institute.id))),
  );
  revalidatePath(`/i/${slug}`, "layout");
}
