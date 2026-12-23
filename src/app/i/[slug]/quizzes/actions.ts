"use server";

import { randomUUID } from "node:crypto";
import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db";
import { batches, questions, quizQuestions, quizzes, type QuizMode } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { examForm, formValues, givenMarks, invalid, questionMarks, quizForm, randomForm, type FormState } from "@/lib/forms";
import { refused } from "@/lib/quizzes";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

function readQuiz(mode: QuizMode, form: FormData, timezone: string) {
  const values = formValues(form);
  const at = (day: string, time: string) => sql`(${`${day} ${time}`}::timestamp at time zone ${timezone})`;
  if (mode === "paper") {
    const parsed = examForm.safeParse(values);
    if (!parsed.success) return { values, problem: invalid(parsed.error, values) };
    const { openDay, openTime, ...rest } = parsed.data;
    return { values, row: { ...rest, opensAt: at(openDay, openTime), autoRelease: false } };
  }
  const parsed = quizForm.safeParse(values);
  if (!parsed.success) return { values, problem: invalid(parsed.error, values) };
  const { openDay, openTime, closeDay, closeTime, ...rest } = parsed.data;
  return { values, row: { ...rest, opensAt: at(openDay, openTime), closesAt: at(closeDay, closeTime) } };
}

export async function createQuiz(slug: string, batchId: string, mode: QuizMode, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(batchId);
  const { values, problem, row } = readQuiz(mode === "paper" ? "paper" : "online", form, institute.timezone);
  if (problem) return problem;
  const id = randomUUID();
  try {
    await asUser(user.id, async (tx) => {
      const [batch] = await tx
        .select({ branchId: batches.branchId })
        .from(batches)
        .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
      if (!batch) notFound();
      await tx.insert(quizzes).values({
        ...row, id, mode: mode === "paper" ? "paper" : "online", instituteId: institute.id, branchId: batch.branchId, batchId, createdBy: user.id,
      });
    });
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  redirect(`/i/${slug}/quizzes/${id}${mode === "paper" ? "" : "/questions"}`);
}

type Changes = Partial<Omit<typeof quizzes.$inferInsert, "opensAt" | "closesAt">> | NonNullable<ReturnType<typeof readQuiz>["row"]>;

async function changeQuiz(slug: string, id: string, changes: Changes, values?: Record<string, string>): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  try {
    const { rowCount } = await asUser(user.id, (tx) =>
      tx.update(quizzes).set(changes).where(and(eq(quizzes.id, id), eq(quizzes.instituteId, institute.id))),
    );
    if (!rowCount) return { error: "You cannot change this quiz.", values };
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  return {};
}

export async function updateQuiz(slug: string, id: string, mode: QuizMode, _state: FormState, form: FormData): Promise<FormState> {
  const { institute } = await requireInstitute(slug);
  const { values, problem, row } = readQuiz(mode, form, institute.timezone);
  if (problem) return problem;
  const state = await changeQuiz(slug, id, row, values);
  if (state.error) return state;
  redirect(`/i/${slug}/quizzes/${id}`);
}

export const publishQuiz = async (slug: string, id: string): Promise<FormState> => changeQuiz(slug, id, { publishedAt: new Date() });
export const hideQuiz = async (slug: string, id: string): Promise<FormState> => changeQuiz(slug, id, { publishedAt: null });
export const setQuizActive = async (slug: string, id: string, isActive: boolean): Promise<FormState> =>
  changeQuiz(slug, id, { isActive });

/** Marks of an exam on paper can be released even when the exam was never shown before. */
export async function releaseResults(slug: string, id: string, mode: QuizMode): Promise<FormState> {
  const now = new Date();
  return changeQuiz(slug, id, mode === "paper" ? { publishedAt: now, releasedAt: now } : { releasedAt: now });
}

async function call(slug: string, statement: ReturnType<typeof sql>, values?: Record<string, string>): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  try {
    await asUser(user.id, (tx) => tx.execute(statement));
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  return {};
}

export async function addQuestions(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const values = formValues(form);
  const chosen = z.array(z.uuid()).max(200).safeParse(form.getAll("question"));
  const marks = questionMarks.safeParse(values.marks);
  if (!marks.success) return { error: "Check the highlighted fields.", fields: { marks: marks.error.issues[0].message }, values };
  if (!chosen.success || chosen.data.length === 0) return { error: "Tick at least one question.", values };
  requireId(id);
  const state = await call(slug, sql`select add_quiz_questions(${id}, ${sql.param(chosen.data)}::uuid[], ${marks.data})`, values);
  if (state.error) return state;
  redirect(`/i/${slug}/quizzes/${id}`);
}

/** Picks questions of a subject or topic that the quiz does not have yet. */
export async function addRandomQuestions(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  const values = formValues(form);
  const parsed = randomForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { place, count, marks } = parsed.data;
  const chosen = await asUser(user.id, (tx) =>
    tx
      .select({ id: questions.id })
      .from(questions)
      .where(
        and(
          eq(questions.instituteId, institute.id), eq(questions.isActive, true), eq(questions.subjectId, place.subjectId),
          place.topicId ? eq(questions.topicId, place.topicId) : undefined,
          notInArray(questions.id, tx.select({ id: quizQuestions.questionId }).from(quizQuestions).where(eq(quizQuestions.quizId, id))),
        ),
      )
      .orderBy(sql`random()`)
      .limit(count),
  );
  if (chosen.length < count) {
    return { error: "Check the highlighted fields.", fields: { count: `The bank has only ${chosen.length} more here.` }, values };
  }
  const state = await call(slug, sql`select add_quiz_questions(${id}, ${sql.param(chosen.map((question) => question.id))}::uuid[], ${marks})`, values);
  if (state.error) return state;
  redirect(`/i/${slug}/quizzes/${id}`);
}

export async function setMarks(slug: string, questionId: string, _state: FormState, form: FormData): Promise<FormState> {
  requireId(questionId);
  const values = formValues(form);
  const marks = questionMarks.safeParse(values.marks);
  if (!marks.success) return { error: "Check the highlighted fields.", fields: { marks: marks.error.issues[0].message }, values };
  return call(slug, sql`select set_question_marks(${questionId}, ${marks.data})`, values);
}

export async function removeFromQuiz(slug: string, questionId: string): Promise<FormState> {
  requireId(questionId);
  return call(slug, sql`select remove_quiz_question(${questionId})`);
}

export async function startQuiz(slug: string, id: string): Promise<FormState> {
  requireId(id);
  const state = await call(slug, sql`select start_quiz(${id})`);
  if (state.error) return state;
  redirect(`/i/${slug}/quizzes/${id}/take`);
}

const answer = z.object({
  chosen: z.array(z.number().int().min(1).max(8)).max(8).nullable(),
  number: z.number().nullable(),
  written: z.string().max(10_000).nullable(),
});
export type Answer = z.infer<typeof answer>;

/** Saves one answer while the student writes. The page is not loaded again, so typing is never interrupted. */
export async function saveAnswer(slug: string, questionId: string, input: Answer): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(questionId);
  const parsed = answer.safeParse(input);
  if (!parsed.success) return { error: "This answer is too long." };
  const { chosen, number, written } = parsed.data;
  try {
    await asUser(user.id, (tx) =>
      tx.execute(sql`select save_quiz_answer(${questionId}, ${sql.param(chosen?.length ? chosen : null)}::smallint[], ${number}, ${written})`),
    );
  } catch (error) {
    return refused(error);
  }
  return {};
}

export async function handInQuiz(slug: string, id: string): Promise<FormState> {
  requireId(id);
  const state = await call(slug, sql`select hand_in_quiz(${id})`);
  if (state.error) return state;
  redirect(`/i/${slug}/quizzes/${id}`);
}

export async function markAnswer(slug: string, answerId: string, _state: FormState, form: FormData): Promise<FormState> {
  requireId(answerId);
  const values = formValues(form);
  const marks = givenMarks.safeParse(values.marks);
  if (!marks.success) return { error: "Check the highlighted fields.", fields: { marks: marks.error.issues[0].message }, values };
  const state = await call(slug, sql`select mark_written_answer(${answerId}, ${marks.data})`, values);
  return state.error ? state : { success: "Marks saved.", values };
}

/** A student with neither marks nor a tick for absent is left out, so marks can be typed in over several days. */
export async function savePaperMarks(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(id);
  const values = formValues(form);
  const fields: Record<string, string> = {};
  const members: string[] = [];
  const marks: (number | null)[] = [];
  const highest = await asUser(user.id, async (tx) => {
    const [quiz] = await tx.select({ marks: quizzes.paperMarks }).from(quizzes).where(and(eq(quizzes.id, id), isNull(quizzes.closesAt)));
    return quiz?.marks;
  });
  if (!highest) notFound();
  for (const [name, value] of Object.entries(values)) {
    const [kind, member] = name.split(":");
    if (kind !== "marks" || !z.uuid().safeParse(member).success) continue;
    const isAbsent = values[`absent:${member}`] === "on";
    if (!value.trim() && !isAbsent) continue;
    const parsed = givenMarks.safeParse(value);
    if (value.trim() && isAbsent) fields[name] = "Give marks or tick absent, not both.";
    else if (!isAbsent && !parsed.success) fields[name] = parsed.error.issues[0].message;
    else if (parsed.data !== undefined && parsed.data > highest) fields[name] = `The highest marks are ${highest}.`;
    members.push(member);
    marks.push(isAbsent ? null : (parsed.data ?? null));
  }
  if (Object.keys(fields).length > 0) return { error: "Check the highlighted fields.", fields, values };
  if (members.length === 0) return { error: "Enter marks for at least one student.", values };
  const state = await call(slug, sql`select save_paper_marks(${id}, ${sql.param(members)}::uuid[], ${sql.param(marks)}::numeric[])`, values);
  return state.error ? state : { success: `Marks saved for ${members.length === 1 ? "1 student" : `${members.length} students`}.`, values };
}
