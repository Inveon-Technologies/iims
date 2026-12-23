"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { requireId, requireInstitute, requireArea } from "@/lib/access";
import type { FormState } from "@/lib/forms";
import { feePaymentUrl, sendRefundNow } from "@/lib/online-payments";
import { PaymentProblem } from "@/lib/razorpay";
import { rejected } from "@/lib/rejected";

const problems: Parameters<typeof rejected>[2] = {
  not_connected: ["pay", "Online payment is not on for this institute."],
  nothing_due: ["pay", "There is nothing to pay online."],
  link_in_progress: ["pay", "A payment link is already being made. Try again in a minute."],
};

/** The address to pay at, or what went wrong. */
async function makeLink(userId: string, admissionId: string, everything: boolean): Promise<{ url: string } | { state: FormState }> {
  try {
    return { url: await feePaymentUrl(userId, admissionId, everything) };
  } catch (error) {
    if (error instanceof PaymentProblem) return { state: { error: error.message } };
    const state = rejected(error, {}, problems);
    return { state: { error: state.fields?.pay ?? state.error } };
  }
}

export async function payFees(slug: string, admissionId: string, everything: boolean): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(admissionId);
  const result = await makeLink(user.id, admissionId, everything);
  if ("state" in result) return result.state;
  redirect(result.url);
}

export async function makePaymentLink(slug: string, admissionId: string, everything: boolean): Promise<FormState> {
  const { user } = await requireArea(slug, "fees");
  requireId(admissionId);
  const result = await makeLink(user.id, admissionId, everything);
  if ("state" in result) return result.state;
  revalidatePath(`/i/${slug}/admissions/${admissionId}/fees`);
  return { success: "Send this link to the student or parent. It works for up to 7 days, and the receipt is made by itself:", link: result.url };
}

export async function sortPayment(slug: string, paymentId: string): Promise<FormState> {
  const { user } = await requireArea(slug, "fees");
  requireId(paymentId);
  await asUser(user.id, (tx) => tx.execute(sql`select sort_online_payment(${paymentId})`));
  revalidatePath(`/i/${slug}/fees`);
  return {};
}

/** Sends back money that came in after the fees had no more room for it. */
export async function refundExtra(slug: string, paymentId: string): Promise<FormState> {
  const { user } = await requireArea(slug, "fees");
  requireId(paymentId);
  let id: string;
  try {
    const { rows } = await asUser(user.id, (tx) => tx.execute<{ id: string }>(sql`select refund_extra_payment(${paymentId}) as id`));
    id = rows[0].id;
  } catch (error) {
    const state = rejected(error, {}, { not_online: ["pay", "Other Razorpay keys are in use now. Refund it in Razorpay, then press Done."] });
    return { error: state.fields?.pay ?? state.error };
  }
  await sendRefundNow(id);
  redirect(`/i/${slug}/fees/refunds/${id}`);
}
