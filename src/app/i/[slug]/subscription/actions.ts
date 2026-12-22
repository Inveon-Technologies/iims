"use server";

import { redirect } from "next/navigation";
import { requireId, requireOwner } from "@/lib/access";
import type { FormState } from "@/lib/forms";
import { subscriptionPaymentUrl } from "@/lib/online-payments";
import { PaymentProblem } from "@/lib/razorpay";
import { rejected } from "@/lib/rejected";

const problems: Parameters<typeof rejected>[2] = {
  plan_not_open: ["plan", "This plan is no longer offered. Load the page again."],
  plan_too_small: ["plan", "You have more students than this plan allows."],
  link_in_progress: ["plan", "A payment is already being prepared. Try again in a minute."],
};

export async function payPlan(slug: string, planId: string, months: 1 | 12): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  requireId(planId);
  let url: string;
  try {
    url = await subscriptionPaymentUrl(user.id, institute.id, planId, months);
  } catch (error) {
    if (error instanceof PaymentProblem) return { error: error.message };
    const state = rejected(error, {}, problems);
    return { error: state.fields?.plan ?? state.error };
  }
  redirect(url);
}
