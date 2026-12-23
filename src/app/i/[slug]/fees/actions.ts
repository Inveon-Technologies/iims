"use server";

import { and, eq, sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { admissions, feePlans, payments } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { cancelForm, feePlanForm, formValues, invalid, paymentForm, refundForm, sortRefundForm, type FormState } from "@/lib/forms";
import { sendRefundNow } from "@/lib/online-payments";
import { rejected } from "@/lib/rejected";

const taken: Parameters<typeof rejected>[2] = {
  less_than_paid: ["total", "The student has already paid more than this. Cancel a receipt first."],
  fee_plans_instalments_check: ["instalments", "The instalments must add up to the fees."],
  fees_not_set: ["amount", "Set the fees first."],
  more_than_due: ["amount", "This is more than the student still owes."],
  paid_in_future: ["paidOn", "Choose today or an earlier day."],
  already_cancelled: ["reason", "This receipt is already cancelled."],
  has_refund: ["reason", "Money of this receipt was given back. Cancel the refund first."],
  more_than_paid: ["amount", "This is more than what is left of this receipt."],
  refund_day: ["refundedOn", "Choose a day from the payment until today."],
  not_online: ["way", "This cannot be sent back online. Give the money back yourself and record it."],
  refund_changed: ["reason", "This refund has changed. Reload the page."],
  fees_changed: ["reason", "The fees have changed since, so this refund cannot be cancelled."],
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

/** The page chooses the refund's id, so sending the same form twice gives the money back once. */
export async function giveRefund(slug: string, paymentId: string, refundId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireArea(slug, "fees");
  requireId(paymentId);
  requireId(refundId);
  const values = formValues(form);
  const parsed = refundForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { amount, reason, fees, way, refundedOn, method, reference } = parsed.data;
  const online = way === "online";
  try {
    await asUser(user.id, (tx) =>
      tx.execute(sql`select make_refund(${refundId}, ${paymentId}, ${amount}, ${reason}, ${fees === "less"}, ${online},
        ${online ? null : refundedOn}, ${method}, ${reference})`),
    );
  } catch (error) {
    return rejected(error, values, taken);
  }
  if (online) await sendRefundNow(refundId);
  refresh(slug);
  redirect(`/i/${slug}/fees/refunds/${refundId}`);
}

/** Runs one change of a refund and shows what the database says about it. */
async function changeRefund(slug: string, query: SQL, values: Record<string, string> = {}): Promise<FormState> {
  const { user } = await requireArea(slug, "fees");
  try {
    await asUser(user.id, (tx) => tx.execute(query));
  } catch (error) {
    const state = rejected(error, values, taken);
    return values.reason ? state : { ...state, error: Object.values(state.fields ?? {})[0] ?? state.error };
  }
  refresh(slug);
  return {};
}

export async function retryRefund(slug: string, refundId: string): Promise<FormState> {
  const state = await changeRefund(slug, sql`select sort_refund(${requireId(refundId)}, null, null)`);
  if (!state.error) await sendRefundNow(refundId);
  refresh(slug);
  return state;
}

export async function sortRefund(slug: string, refundId: string, _state: FormState, form: FormData): Promise<FormState> {
  const values = formValues(form);
  const parsed = sortRefundForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return changeRefund(slug, sql`select sort_refund(${requireId(refundId)}, ${parsed.data.method}, ${parsed.data.reference})`);
}

export async function cancelRefund(slug: string, refundId: string, _state: FormState, form: FormData): Promise<FormState> {
  const values = formValues(form);
  const parsed = cancelForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return changeRefund(slug, sql`select cancel_refund(${requireId(refundId)}, ${parsed.data.reason})`, values);
}
