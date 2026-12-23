"use server";

import { randomInt } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { enquiries, enquiryCalls, enquiryForms } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { callForm, enquiryForm, formLinkForm, formValues, invalid, newEnquiryForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";
import { today } from "@/lib/teaching";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

export async function createEnquiry(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "enquiries");
  const values = formValues(form);
  const parsed = newEnquiryForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  let id: string;
  try {
    [{ id }] = await asUser(user.id, (tx) =>
      tx
        .insert(enquiries)
        .values({ ...parsed.data, instituteId: institute.id })
        .returning({ id: enquiries.id }),
    );
  } catch (error) {
    return rejected(error, values);
  }
  redirect(`/i/${slug}/enquiries/${id}`);
}

export async function updateEnquiry(
  slug: string,
  enquiryId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "enquiries");
  const values = formValues(form);
  const parsed = enquiryForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, (tx) =>
    tx
      .update(enquiries)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(enquiries.id, enquiryId), eq(enquiries.instituteId, institute.id))),
  );
  refresh(slug);
  return { success: "Enquiry saved." };
}

/** Records a call. "Not interested" closes the enquiry, anything else plans the next call. */
export async function recordCall(
  slug: string,
  enquiryId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "enquiries");
  const values = formValues(form);
  const parsed = callForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const lost = parsed.data.outcome === "not_interested";
  const nextCallOn = lost ? null : parsed.data.nextCallOn;
  const saved = await asUser(user.id, async (tx) => {
    const [enquiry] = await tx
      .update(enquiries)
      .set({ nextCallOn, status: lost ? "lost" : "open", updatedAt: new Date() })
      .where(
        and(eq(enquiries.id, enquiryId), eq(enquiries.instituteId, institute.id), eq(enquiries.status, "open")),
      )
      .returning({ branchId: enquiries.branchId });
    if (!enquiry) return false;
    await tx.insert(enquiryCalls).values({
      ...parsed.data,
      nextCallOn,
      enquiryId,
      instituteId: institute.id,
      branchId: enquiry.branchId,
      calledBy: user.id,
    });
    return true;
  });
  if (!saved) return { error: "This enquiry is already closed. Reload the page.", values };
  refresh(slug);
  return { success: "Call saved." };
}

export async function reopenEnquiry(slug: string, enquiryId: string) {
  const { user, institute } = await requireArea(slug, "enquiries");
  await asUser(user.id, (tx) =>
    tx
      .update(enquiries)
      .set({ status: "open", nextCallOn: today(institute.timezone).date, updatedAt: new Date() })
      .where(
        and(eq(enquiries.id, enquiryId), eq(enquiries.instituteId, institute.id), eq(enquiries.status, "lost")),
      ),
  );
  refresh(slug);
}

/** Tries a lead that could not be added once more, or takes it off the list. */
export async function sortLead(slug: string, eventId: string, again: boolean): Promise<FormState> {
  const { user } = await requireArea(slug, "enquiries");
  requireId(eventId);
  await asUser(user.id, (tx) => tx.execute(sql`select sort_lead(${eventId}, ${again === true})`));
  refresh(slug);
  return {};
}

// No letters or digits that look alike, because people type these from a poster.
const CODE_LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

export async function createFormLink(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "enquiries");
  const values = formValues(form);
  const parsed = formLinkForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const code = Array.from({ length: 10 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
  let id: string;
  try {
    [{ id }] = await asUser(user.id, (tx) =>
      tx
        .insert(enquiryForms)
        .values({ ...parsed.data, code, instituteId: institute.id })
        .returning({ id: enquiryForms.id }),
    );
  } catch (error) {
    return rejected(error, values);
  }
  redirect(`/i/${slug}/enquiries/forms/${id}`);
}

export async function setFormActive(slug: string, formId: string, isActive: boolean) {
  const { user, institute } = await requireArea(slug, "enquiries");
  await asUser(user.id, (tx) =>
    tx
      .update(enquiryForms)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(enquiryForms.id, formId), eq(enquiryForms.instituteId, institute.id))),
  );
  refresh(slug);
}
