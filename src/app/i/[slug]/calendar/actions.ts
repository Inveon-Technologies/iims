"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { holidays } from "@/db/schema";
import { requireId, requireManager } from "@/lib/access";
import { formValues, holidayForm, invalid, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

export async function addHoliday(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  const values = formValues(form);
  const parsed = holidayForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, (tx) => tx.insert(holidays).values({ ...parsed.data, instituteId: institute.id }));
  } catch (error) {
    return rejected(error, values);
  }
  revalidatePath(`/i/${slug}`, "layout");
  return { success: "Holiday added. The weekly classes on those days are left out." };
}

export async function removeHoliday(slug: string, id: string): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  requireId(id);
  await asUser(user.id, (tx) => tx.delete(holidays).where(and(eq(holidays.id, id), eq(holidays.instituteId, institute.id))));
  revalidatePath(`/i/${slug}`, "layout");
  return {};
}
