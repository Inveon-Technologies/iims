"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { offers } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { formValues, invalid, newOfferForm, offerForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

export async function createOffer(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "enquiries");
  const values = formValues(form);
  const place = newOfferForm.safeParse(values);
  const parsed = offerForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  if (!place.success) return invalid(place.error, values);
  let id: string;
  try {
    [{ id }] = await asUser(user.id, (tx) =>
      tx.insert(offers).values({ ...parsed.data, ...place.data, instituteId: institute.id }).returning({ id: offers.id }),
    );
  } catch (error) {
    return rejected(error, values);
  }
  refresh(slug);
  redirect(`/i/${slug}/offers/${id}`);
}

export async function updateOffer(slug: string, offerId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "enquiries");
  requireId(offerId);
  const values = formValues(form);
  const parsed = offerForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const saved = await asUser(user.id, (tx) =>
    tx
      .update(offers)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(offers.id, offerId), eq(offers.instituteId, institute.id)))
      .returning({ id: offers.id }),
  );
  if (saved.length === 0) return { error: "Only the owner can change this offer.", values };
  refresh(slug);
  return { success: "Offer saved." };
}

export async function setOfferActive(slug: string, offerId: string, isActive: boolean) {
  const { user, institute } = await requireArea(slug, "enquiries");
  requireId(offerId);
  await asUser(user.id, (tx) =>
    tx.update(offers).set({ isActive, updatedAt: new Date() }).where(and(eq(offers.id, offerId), eq(offers.instituteId, institute.id))),
  );
  refresh(slug);
}

export async function sendOffer(slug: string, offerId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireArea(slug, "enquiries");
  requireId(offerId);
  const people = z.array(z.uuid()).max(500).safeParse(form.getAll("people"));
  if (!people.success) return { error: "Choose at most 500 people at a time." };
  if (people.data.length === 0) return { error: "Choose at least one person." };
  let sent: number;
  try {
    const { rows } = await asUser(user.id, (tx) =>
      tx.execute<{ sent: number }>(sql`select send_offer(${offerId}, ${sql.param(people.data)}::uuid[]) as sent`),
    );
    sent = rows[0].sent;
  } catch (error) {
    if (databaseError(error)?.message === "offer_over") return { error: "This offer is not open now, so it cannot be sent." };
    return rejected(error, {});
  }
  refresh(slug);
  if (sent === 0) return { error: "Nobody was left to send it to. They have it already, or have no email address or WhatsApp." };
  return { success: `The offer is on its way to ${sent === 1 ? "1 person" : `${sent} people`}. At night it waits until 9 in the morning.` };
}
