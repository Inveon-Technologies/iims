"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { paymentSecrets, paymentSettings } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { env } from "@/lib/env";
import { formValues, gatewayForm, invalid, type FormState } from "@/lib/forms";
import { checkAccount, PaymentProblem } from "@/lib/razorpay";
import { seal } from "@/lib/seal";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

export async function connectPayments(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  // The secret is left out of what goes back to the page.
  const { secret: typed, ...values } = formValues(form);
  const parsed = gatewayForm.safeParse({ ...values, secret: typed });
  if (!parsed.success) return invalid(parsed.error, values);
  const { keyId, secret } = parsed.data;
  if (!secret) return { error: "Check the highlighted fields.", fields: { secret: "Enter the key secret." }, values };
  try {
    await checkAccount({ apiUrl: env().RAZORPAY_API_URL, keyId, secret });
  } catch (error) {
    if (error instanceof PaymentProblem) return { error: error.message, values };
    throw error;
  }
  const sealed = seal(env().AUTH_SECRET, secret);
  await asUser(user.id, async (tx) => {
    await tx
      .insert(paymentSecrets)
      .values({ instituteId: institute.id, sealed })
      .onConflictDoUpdate({ target: paymentSecrets.instituteId, set: { sealed, updatedAt: new Date() } });
    await tx
      .insert(paymentSettings)
      .values({ instituteId: institute.id, keyId })
      .onConflictDoUpdate({ target: paymentSettings.instituteId, set: { keyId, updatedAt: new Date() } });
  });
  refresh(slug);
  return { success: "Razorpay accepted the keys. Online payment is on." };
}

export async function disconnectPayments(slug: string): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  await asUser(user.id, async (tx) => {
    await tx.update(paymentSecrets).set({ sealed: "", updatedAt: new Date() }).where(eq(paymentSecrets.instituteId, institute.id));
    await tx
      .update(paymentSettings)
      .set({ keyId: null, updatedAt: new Date() })
      .where(eq(paymentSettings.instituteId, institute.id));
  });
  refresh(slug);
  return { success: "Online payment is off. The key secret is deleted." };
}
