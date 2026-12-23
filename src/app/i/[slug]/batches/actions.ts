"use server";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db";
import { databaseError, type Transaction } from "@/db/as-user";
import { batches, batchMembers, batchNotes, topicProgress } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { batchForm, formValues, invalid, newBatchForm, noteForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";
import { today } from "@/lib/teaching";

const taken: Parameters<typeof rejected>[2] = {
  batches_branch_id_name_key: ["name", "Another batch in this branch already has this name."],
};
const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

function readBatch(form: FormData) {
  const days = form.getAll("weekdays").map(String);
  const values: Record<string, string> = { ...formValues(form), weekdays: days.join(",") };
  return { values, parsed: batchForm.safeParse({ ...values, weekdays: days }) };
}

/** The batch and branch of a row, taken from the database rather than from the browser. */
async function findBatch(tx: Transaction, instituteId: string, batchId: string) {
  const [batch] = await tx
    .select({ batchId: batches.id, branchId: batches.branchId, instituteId: batches.instituteId })
    .from(batches)
    .where(and(eq(batches.id, batchId), eq(batches.instituteId, instituteId)));
  return batch ?? notFound();
}

export async function createBatch(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  const { values, parsed } = readBatch(form);
  if (!parsed.success) return invalid(parsed.error, values);
  const place = newBatchForm.safeParse(values);
  if (!place.success) return invalid(place.error, values);
  // The id is made here because a teacher may read the batch only once the database has
  // made them its teacher, which happens just after the insert.
  const id = randomUUID();
  try {
    await asUser(user.id, (tx) =>
      tx.insert(batches).values({ ...parsed.data, ...place.data, id, instituteId: institute.id, createdBy: user.id }),
    );
  } catch (error) {
    return rejected(error, values, taken);
  }
  redirect(`/i/${slug}/batches/${id}`);
}

export async function updateBatch(
  slug: string,
  batchId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  const { values, parsed } = readBatch(form);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    const { rowCount } = await asUser(user.id, (tx) =>
      tx
        .update(batches)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id))),
    );
    if (!rowCount) return { error: "You cannot change this batch.", values };
  } catch (error) {
    return rejected(error, values, taken);
  }
  refresh(slug);
  redirect(`/i/${slug}/batches/${batchId}`);
}

export async function setBatchActive(slug: string, batchId: string, isActive: boolean) {
  const { user, institute } = await requireInstitute(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(batches)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id))),
  );
  refresh(slug);
}

export async function addBatchMembers(
  slug: string,
  batchId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute, canTeachIn } = await requireInstitute(slug);
  const chosen = z.array(z.uuid()).min(1).max(500).safeParse(form.getAll("membershipId"));
  if (!chosen.success) return { error: "Choose at least one person." };
  try {
    await asUser(user.id, async (tx) => {
      const batch = await findBatch(tx, institute.id, batchId);
      const insert = tx.insert(batchMembers).values(chosen.data.map((membershipId) => ({ ...batch, membershipId })));
      // Only a manager may bring back someone who was taken out.
      await (canTeachIn(batch.branchId)
        ? insert.onConflictDoUpdate({
            target: [batchMembers.batchId, batchMembers.membershipId],
            set: { isActive: true, updatedAt: new Date() },
          })
        : insert);
    });
  } catch (error) {
    if (databaseError(error)?.constraint === "batch_members_batch_id_membership_id_key") {
      return { error: "A student you chose was taken out of this batch before. Ask your branch admin to add them back." };
    }
    return rejected(error, {});
  }
  refresh(slug);
  return { success: "Added to the batch." };
}

export async function removeBatchMember(slug: string, id: string) {
  const { user, institute } = await requireInstitute(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(batchMembers)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(batchMembers.id, id), eq(batchMembers.instituteId, institute.id))),
  );
  refresh(slug);
}

export async function setTopicDone(slug: string, batchId: string, topicId: string, done: boolean) {
  const { user, institute } = await requireInstitute(slug);
  const completedOn = done ? today(institute.timezone).date : null;
  await asUser(user.id, async (tx) => {
    const batch = await findBatch(tx, institute.id, batchId);
    await tx
      .insert(topicProgress)
      .values({ ...batch, topicId, completedOn })
      .onConflictDoUpdate({
        target: [topicProgress.batchId, topicProgress.topicId],
        set: { completedOn, updatedAt: new Date() },
      });
  });
  refresh(slug);
}

export async function addNote(slug: string, batchId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  const values = formValues(form);
  const parsed = noteForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, async (tx) => {
      const batch = await findBatch(tx, institute.id, batchId);
      await tx.insert(batchNotes).values({ ...batch, ...parsed.data });
    });
  } catch (error) {
    return rejected(error, values);
  }
  refresh(slug);
  return { success: "Note shared with the batch." };
}

export async function copyNotes(slug: string, batchId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(batchId);
  const values = formValues(form);
  const from = z.uuid().safeParse(values.from);
  if (!from.success) return { error: "Check the highlighted fields.", fields: { from: "Choose a batch." }, values };
  let copied: number;
  try {
    const { rows } = await asUser(user.id, (tx) => tx.execute<{ copied: number }>(sql`select copy_notes(${from.data}, ${batchId}) as copied`));
    copied = rows[0].copied;
  } catch (error) {
    return rejected(error, values);
  }
  refresh(slug);
  return { success: copied === 0 ? "There was nothing new to copy." : copied === 1 ? "1 note copied." : `${copied} notes copied.` };
}

export async function removeNote(slug: string, id: string) {
  const { user, institute } = await requireInstitute(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(batchNotes)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(batchNotes.id, id), eq(batchNotes.instituteId, institute.id))),
  );
  refresh(slug);
}
