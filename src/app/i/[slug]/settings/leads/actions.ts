"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { leadAccounts, leadSecrets, leadTokens, type LeadChannel } from "@/db/schema";
import { requireId, requireOwner } from "@/lib/access";
import { env } from "@/lib/env";
import { appSecretForm, formValues, invalid, leadNumberForm, leadPageForm, leadPlaceForm, type FormState } from "@/lib/forms";
import { connectNumber, connectPage } from "@/lib/meta";
import { rejected } from "@/lib/rejected";
import { seal } from "@/lib/seal";
import { SendProblem } from "@/lib/whatsapp";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

/** Saves the app secret, and makes the address that Meta calls the first time. */
export async function saveAppSecret(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const parsed = appSecretForm.safeParse(formValues(form));
  // The secret never goes back to the page.
  if (!parsed.success) return invalid(parsed.error, {});
  const sealed = seal(env().AUTH_SECRET, parsed.data.secret);
  await asUser(user.id, async (tx) => {
    // Written by hand, because the app may set no other column, not even to its default.
    await tx.execute(sql`insert into lead_hooks (institute_id) values (${institute.id}) on conflict do nothing`);
    await tx
      .insert(leadSecrets)
      .values({ instituteId: institute.id, sealed })
      .onConflictDoUpdate({ target: leadSecrets.instituteId, set: { sealed, updatedAt: new Date() } });
  });
  refresh(slug);
  return { success: "App secret saved." };
}

type Row = { channel: LeadChannel; externalId: string; name: string; branchId: string; courseId: string | null };

async function saveAccount(userId: string, instituteId: string, row: Row, token?: string) {
  await asUser(userId, async (tx) => {
    const { branchId, courseId, name } = row;
    const [{ id }] = await tx
      .insert(leadAccounts)
      .values({ ...row, instituteId })
      .onConflictDoUpdate({
        target: [leadAccounts.instituteId, leadAccounts.channel, leadAccounts.externalId],
        set: { branchId, courseId, name, isActive: true, updatedAt: new Date() },
      })
      .returning({ id: leadAccounts.id });
    if (!token) return;
    const sealed = seal(env().AUTH_SECRET, token);
    await tx
      .insert(leadTokens)
      .values({ accountId: id, instituteId, sealed })
      .onConflictDoUpdate({ target: leadTokens.accountId, set: { sealed, updatedAt: new Date() } });
  });
}

export async function addPage(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const { token: typed, ...values } = formValues(form);
  const parsed = leadPageForm.safeParse({ ...values, token: typed });
  if (!parsed.success) return invalid(parsed.error, values);
  const { pageId, token, branchId, courseId } = parsed.data;
  try {
    const page = await connectPage({ apiUrl: env().META_API_URL, token }, pageId);
    const name = page.name.trim().slice(0, 120).padEnd(2, ".");
    await saveAccount(user.id, institute.id, { channel: "page", externalId: pageId, name, branchId, courseId }, page.token);
  } catch (error) {
    if (error instanceof SendProblem) return { error: error.message, values };
    return rejected(error, values);
  }
  refresh(slug);
  return { success: "Page connected. New leads from its Facebook and Instagram forms arrive in Enquiries." };
}

export async function addNumber(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const { token: typed, ...values } = formValues(form);
  const parsed = leadNumberForm.safeParse({ ...values, token: typed });
  if (!parsed.success) return invalid(parsed.error, values);
  const { phoneId, accountId, token, name, branchId, courseId } = parsed.data;
  try {
    // The token is used this once. Reading messages does not need it afterwards.
    await connectNumber({ apiUrl: env().META_API_URL, token }, phoneId, accountId);
    await saveAccount(user.id, institute.id, { channel: "whatsapp", externalId: phoneId, name, branchId, courseId });
  } catch (error) {
    if (error instanceof SendProblem) return { error: error.message, values };
    return rejected(error, values);
  }
  refresh(slug);
  return { success: "Number connected. The first message of someone new becomes an enquiry." };
}

export async function moveAccount(slug: string, accountId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  requireId(accountId);
  const values = formValues(form);
  const parsed = leadPlaceForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, (tx) =>
    tx
      .update(leadAccounts)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(leadAccounts.id, accountId), eq(leadAccounts.instituteId, institute.id))),
  );
  refresh(slug);
  return { success: "Saved." };
}

export async function setAccountActive(slug: string, accountId: string, isActive: boolean) {
  const { user, institute } = await requireOwner(slug);
  requireId(accountId);
  await asUser(user.id, (tx) =>
    tx
      .update(leadAccounts)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(leadAccounts.id, accountId), eq(leadAccounts.instituteId, institute.id))),
  );
  refresh(slug);
}
