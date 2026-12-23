"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { inveonDetails, plans, trialSettings } from "@/db/schema";
import { requireId, requireInveon } from "@/lib/access";
import { formValues, inveonForm, invalid, planForm, subscriptionForm, trialForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

const taken: Parameters<typeof rejected>[2] = { plans_name_key: ["name", "Another plan has this name."] };
const refresh = () => revalidatePath("/", "layout");

/** The database lets only Inveon's staff change any of this. */
export async function savePlan(planId: string | null, _state: FormState, form: FormData): Promise<FormState> {
  const user = await requireInveon();
  const values = formValues(form);
  const parsed = planForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, async (tx) => {
      if (planId) await tx.update(plans).set({ ...parsed.data, updatedAt: new Date() }).where(eq(plans.id, requireId(planId)));
      else await tx.insert(plans).values(parsed.data);
    });
  } catch (error) {
    return rejected(error, values, taken);
  }
  refresh();
  return { success: planId ? "Plan saved. The change counts from the next payment." : "Plan added." };
}

export async function setPlanActive(planId: string, isActive: boolean): Promise<FormState> {
  const user = await requireInveon();
  await asUser(user.id, (tx) => tx.update(plans).set({ isActive, updatedAt: new Date() }).where(eq(plans.id, requireId(planId))));
  refresh();
  return {};
}

export async function saveTrial(_state: FormState, form: FormData): Promise<FormState> {
  const user = await requireInveon();
  const values = formValues(form);
  const parsed = trialForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, (tx) =>
    tx.update(trialSettings).set({ ...parsed.data, updatedAt: new Date() }).where(eq(trialSettings.onlyRow, true)),
  );
  refresh();
  return { success: "Trial saved. It counts for institutes that join from now on." };
}

export async function saveSubscription(instituteId: string, _state: FormState, form: FormData): Promise<FormState> {
  const user = await requireInveon();
  requireId(instituteId);
  const values = formValues(form);
  const parsed = subscriptionForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { planId, studentLimit, until, note } = parsed.data;
  try {
    await asUser(user.id, (tx) =>
      tx.execute(sql`select inveon_set_subscription(${instituteId}, ${planId}, ${studentLimit}, ${until}, ${note})`),
    );
  } catch (error) {
    return rejected(error, values);
  }
  refresh();
  return { success: "Subscription saved. The institute sees this in its activity." };
}

export async function saveInveonDetails(_state: FormState, form: FormData): Promise<FormState> {
  const user = await requireInveon();
  const values = formValues(form);
  const parsed = inveonForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, (tx) => tx.update(inveonDetails).set({ ...parsed.data, updatedAt: new Date() }).where(eq(inveonDetails.onlyRow, true)));
  refresh();
  return { success: "Saved. Every payment from now on gets an invoice with these details." };
}
