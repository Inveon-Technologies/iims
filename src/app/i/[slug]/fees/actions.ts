"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { admissions, feePlans, payments } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { cancelForm, feePlanForm, formValues, invalid, paymentForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

const taken: Parameters<typeof rejected>[2] = {
  less_than_paid: ["total", "The student has already paid more than this. Cancel a receipt first."],
  fee_plans_instalments_check: ["instalments", "The instalments must add up to the fees."],
  fees_not_set: ["amount", "Set the fees first."],
  more_than_due: ["amount", "This is more than the student still owes."],
  paid_in_future: ["paidOn", "Choose today or an earlier day."],
  already_cancelled: ["reason", "This receipt is already cancelled."],
};
const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");
const gone: FormState = { error: "This student was not found." };

const findBranch = (userId: string, instituteId: string, admissionId: string) =>
  asUser(userId, async (tx) => {
    const [found] = await tx
      .select({ branchId: admissions.branchId })
      .from(admissions)
      .where(and(eq(admissions.id, admissionId), eq(admissions.instituteId, instituteId)));
    return found?.branchId;
  });

export async function saveFeePlan(
  slug: string,
  admissionId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "fees");
  requireId(admissionId);
  const values = formValues(form);
  const parsed = feePlanForm.safeParse({ ...values, dueOn: form.getAll("dueOn"), amount: form.getAll("amount") });
  if (!parsed.success) return invalid(parsed.error, values);
  const branchId = await findBranch(user.id, institute.id, admissionId);
  if (!branchId) return gone;
  try {
    await asUser(user.id, (tx) =>
      tx
        .insert(feePlans)
        .values({ ...parsed.data, instituteId: institute.id, branchId, admissionId })
        .onConflictDoUpdate({ target: feePlans.admissionId, set: { ...parsed.data, updatedAt: new Date() } }),
    );
  } catch (error) {
    return rejected(error, values, taken);
  }
  refresh(slug);
  return { success: "Fees saved." };
}

/** The page chooses the payment's id, so sending the same form twice makes one receipt. */
export async function recordPayment(
  slug: string,
  admissionId: string,
  paymentId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "fees");
  requireId(admissionId);
  requireId(paymentId);
  const values = formValues(form);
  const parsed = paymentForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const branchId = await findBranch(user.id, institute.id, admissionId);
  if (!branchId) return gone;
  const { amount, ...payment } = parsed.data;
  try {
    await asUser(user.id, (tx) =>
      tx
        .insert(payments)
        .values({ ...payment, id: paymentId, amountPaise: amount, instituteId: institute.id, branchId, admissionId }),
    );
  } catch (error) {
    const [earlier] = await asUser(user.id, (tx) =>
      tx
        .select({ amount: payments.amountPaise, method: payments.method, admissionId: payments.admissionId })
        .from(payments)
        .where(eq(payments.id, paymentId)),
    );
    if (!earlier) return rejected(error, values, taken);
    if (earlier.amount !== amount || earlier.method !== payment.method || earlier.admissionId !== admissionId) {
      return { error: "A payment was already recorded from this page. Reload it before you record another one.", values };
    }
  }
  refresh(slug);
  redirect(`/i/${slug}/fees/receipts/${paymentId}`);
}

export async function cancelReceipt(
  slug: string,
  paymentId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "fees");
  requireId(paymentId);
  const values = formValues(form);
  const parsed = cancelForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, (tx) =>
      tx
        .update(payments)
        .set({ cancelReason: parsed.data.reason })
        .where(and(eq(payments.id, paymentId), eq(payments.instituteId, institute.id))),
    );
  } catch (error) {
    return rejected(error, values, taken);
  }
  refresh(slug);
  return { success: "Receipt cancelled." };
}
