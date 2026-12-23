"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { branches } from "@/db/schema";
import { requireManager, requireOwner } from "@/lib/access";
import { branchForm, formValues, invalid, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

function codeTaken(error: unknown, values: Record<string, string>): FormState {
  return rejected(error, values, { branches_institute_id_code_key: ["code", "Another branch already uses this code."] });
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

export async function setBranchActive(slug: string, branchId: string, isActive: boolean): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  try {
    await asUser(user.id, (tx) =>
      tx
        .update(branches)
        .set({ isActive, updatedAt: new Date() })
        .where(and(eq(branches.id, branchId), eq(branches.instituteId, institute.id))),
    );
  } catch (error) {
    return rejected(error, {});
  }
  revalidatePath(`/i/${slug}`, "layout");
  return {};
}
