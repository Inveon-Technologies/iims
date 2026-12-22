"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { messageSettings, whatsappTokens, type MessageChannel } from "@/db/schema";
import { requireId, requireManager, requireOwner } from "@/lib/access";
import { env } from "@/lib/env";
import { formValues, invalid, reminderForm, testPhoneForm, whatsappForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";
import { seal } from "@/lib/seal";

const refresh = (slug: string) => revalidatePath(`/i/${slug}/messages`, "layout");

export async function saveReminders(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = reminderForm.safeParse({ ...values, feeDays: form.getAll("feeDays") });
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, (tx) =>
    tx
      .insert(messageSettings)
      .values({ ...parsed.data, instituteId: institute.id })
      .onConflictDoUpdate({ target: messageSettings.instituteId, set: { ...parsed.data, updatedAt: new Date() } }),
  );
  refresh(slug);
  return { success: "Reminders saved." };
}

export async function connectWhatsapp(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  // The token is left out of what goes back to the page.
  const { token: _token, ...values } = formValues(form);
  const parsed = whatsappForm.safeParse({ ...values, token: _token });
  if (!parsed.success) return invalid(parsed.error, values);
  const { phoneId, language, token } = parsed.data;
  const missing = await asUser(user.id, async (tx) => {
    const [current] = await tx
      .select({ phoneId: messageSettings.whatsappPhoneId })
      .from(messageSettings)
      .where(eq(messageSettings.instituteId, institute.id));
    if (!token && !current?.phoneId) return true;
    if (token) {
      const sealed = seal(env().AUTH_SECRET, token);
      await tx
        .insert(whatsappTokens)
        .values({ instituteId: institute.id, sealed })
        .onConflictDoUpdate({ target: whatsappTokens.instituteId, set: { sealed, updatedAt: new Date() } });
    }
    const choice = { whatsappPhoneId: phoneId, whatsappLanguage: language };
    await tx
      .insert(messageSettings)
      .values({ ...choice, instituteId: institute.id })
      .onConflictDoUpdate({ target: messageSettings.instituteId, set: { ...choice, updatedAt: new Date() } });
    return false;
  });
  if (missing) return { error: "Check the highlighted fields.", fields: { token: "Enter the access token." }, values };
  refresh(slug);
  return { success: "WhatsApp saved. Send yourself a test message to check it." };
}

export async function disconnectWhatsapp(slug: string): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  await asUser(user.id, async (tx) => {
    await tx.update(whatsappTokens).set({ sealed: "", updatedAt: new Date() }).where(eq(whatsappTokens.instituteId, institute.id));
    await tx
      .update(messageSettings)
      .set({ whatsappPhoneId: null, updatedAt: new Date() })
      .where(eq(messageSettings.instituteId, institute.id));
  });
  refresh(slug);
  return { success: "WhatsApp disconnected. The token is deleted." };
}

export async function sendTest(slug: string, channel: MessageChannel, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  let phone: string | null = null;
  if (channel === "whatsapp") {
    const parsed = testPhoneForm.safeParse(values);
    if (!parsed.success) return invalid(parsed.error, values);
    phone = parsed.data.phone;
  }
  try {
    await asUser(user.id, (tx) =>
      tx.execute(sql`select send_test_message(${institute.id}, ${channel === "whatsapp" ? "whatsapp" : "email"}, ${phone})`),
    );
  } catch (error) {
    const state = rejected(error, values, { too_many_tests: ["phone", "You have sent 10 tests in the last hour. Try again later."] });
    return { ...state, error: state.fields?.phone ?? state.error };
  }
  refresh(slug);
  return { success: `The test ${channel === "whatsapp" ? "message" : `email to ${user.email}`} goes out within a minute. See the result under Sent messages.` };
}

export async function retryMessage(slug: string, messageId: string): Promise<FormState> {
  const { user } = await requireManager(slug);
  requireId(messageId);
  await asUser(user.id, (tx) => tx.execute(sql`select retry_message(${messageId})`));
  refresh(slug);
  return {};
}
