"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { questionRequests, questions } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { draftForm, formValues, invalid, questionForm, type FormState } from "@/lib/forms";
import { env } from "@/lib/env";
import { refused } from "@/lib/quizzes";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

export async function addQuestion(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireStaff(slug);
  const values = formValues(form);
  const parsed = questionForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, (tx) => tx.insert(questions).values({ ...parsed.data, instituteId: institute.id, createdBy: user.id }));
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  // The place and kind stay, because questions are mostly written several at a time.
  return { success: "Question added. You can write the next one.", values: { kind: values.kind, place: values.place } };
}

export async function updateQuestion(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireStaff(slug);
  requireId(id);
  const values = formValues(form);
  const parsed = questionForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    const { rowCount } = await asUser(user.id, (tx) =>
      tx
        .update(questions)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(questions.id, id), eq(questions.instituteId, institute.id))),
    );
    if (!rowCount) return { error: "Only the person who wrote this question and the owner can change it.", values };
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  redirect(`/i/${slug}/questions`);
}

/** Asks the assistant for questions. They wait on the same page until the teacher picks the good ones. */
export async function requestDrafts(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireStaff(slug);
  const values = formValues(form);
  const parsed = draftForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { subjectId, topicId, kinds, wanted, wishes } = parsed.data;
  try {
    await asUser(user.id, (tx) =>
      tx.execute(sql`select request_questions(
        ${institute.id}, ${subjectId}, ${topicId}, ${sql.param(kinds)}::question_kind[], ${wanted}, ${wishes}, ${env().AI_CHECKS_PER_MONTH})`),
    );
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  return {};
}

const openRequest = (userId: string, instituteId: string, id: string) =>
  and(
    eq(questionRequests.id, id), eq(questionRequests.instituteId, instituteId), eq(questionRequests.requestedBy, userId), isNull(questionRequests.closedAt),
  );

/** Puts the ticked drafts into the bank. The others are gone. */
export async function keepDrafts(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireStaff(slug);
  requireId(id);
  const chosen = form.getAll("draft").map(Number);
  if (chosen.length === 0) return { error: "Tick at least one question." };
  try {
    const kept = await asUser(user.id, async (tx) => {
      const [request] = await tx.update(questionRequests).set({ closedAt: new Date() }).where(openRequest(user.id, institute.id, id)).returning();
      const rows = (request?.drafts ?? []).filter((_, index) => chosen.includes(index));
      if (!request || rows.length === 0) return 0;
      const { subjectId, topicId } = request;
      await tx.insert(questions).values(rows.map((draft) => ({ ...draft, subjectId, topicId, instituteId: institute.id, createdBy: user.id })));
      return rows.length;
    });
    if (!kept) return { error: "These drafts were used already. Reload the page." };
  } catch (error) {
    return refused(error);
  }
  refresh(slug);
  redirect(`/i/${slug}/questions`);
}

export async function discardDrafts(slug: string, id: string): Promise<FormState> {
  const { user, institute } = await requireStaff(slug);
  requireId(id);
  await asUser(user.id, (tx) => tx.update(questionRequests).set({ closedAt: new Date() }).where(openRequest(user.id, institute.id, id)));
  refresh(slug);
  return {};
}

export async function removeQuestion(slug: string, id: string) {
  const { user, institute } = await requireStaff(slug);
  requireId(id);
  await asUser(user.id, (tx) =>
    tx
      .update(questions)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(questions.id, id), eq(questions.instituteId, institute.id))),
  );
  refresh(slug);
  redirect(`/i/${slug}/questions`);
}
