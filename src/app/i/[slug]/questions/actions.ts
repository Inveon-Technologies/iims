"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { questions } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { formValues, invalid, questionForm, type FormState } from "@/lib/forms";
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
