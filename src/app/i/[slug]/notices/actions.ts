"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { batches, notices } from "@/db/schema";
import { requireId, requireInstitute, requireStaff } from "@/lib/access";
import { formValues, invalid, noticeForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

/** The database checks that the person may write to the place they chose. */
export async function writeNotice(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireStaff(slug);
  const values = formValues(form);
  const parsed = noticeForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { place, ...notice } = parsed.data;
  const [kind, id] = place.split(":");
  try {
    await asUser(user.id, async (tx) => {
      let where: { branchId: string | null; batchId: string | null } = { branchId: kind === "branch" ? requireId(id) : null, batchId: null };
      if (kind === "batch") {
        const [batch] = await tx
          .select({ batchId: batches.id, branchId: batches.branchId })
          .from(batches)
          .where(and(eq(batches.id, requireId(id)), eq(batches.instituteId, institute.id)));
        if (batch) where = batch;
      }
      // The two people columns are filled in by the database.
      await tx.insert(notices).values({ ...notice, ...where, instituteId: institute.id, createdBy: user.id, createdByName: user.name });
    });
  } catch (error) {
    return rejected(error, values);
  }
  refresh(slug);
  return { success: notice.byEmail && notice.audience !== "staff" ? "Notice sent. The emails go out in a few minutes." : "Notice sent." };
}

export async function removeNotice(slug: string, id: string): Promise<FormState> {
  const { user, institute } = await requireStaff(slug);
  requireId(id);
  await asUser(user.id, (tx) => tx.update(notices).set({ isActive: false }).where(and(eq(notices.id, id), eq(notices.instituteId, institute.id))));
  refresh(slug);
  return {};
}

export async function markRead(slug: string) {
  const { user, institute } = await requireInstitute(slug);
  await asUser(user.id, (tx) => tx.execute(sql`select read_notices(${institute.id})`));
  refresh(slug);
}
