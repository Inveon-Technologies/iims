"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { asUser } from "@/db";
import { databaseError, type Transaction } from "@/db/as-user";
import { assignmentGuides, assignments, batches, submissions } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { env } from "@/lib/env";
import { refused, splitMoment } from "@/lib/assignments";
import { answerForm, assignmentForm, formValues, invalid, markForm, redoForm, scoresForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");
const taken: Parameters<typeof refused>[2] = {
  marks_given: ["maxMarks", "Some students already have marks, so this cannot change."],
};

function readAssignment(form: FormData, timezone: string) {
  const values = formValues(form);
  const parsed = assignmentForm.safeParse(values);
  if (!parsed.success) return { values, problem: invalid(parsed.error, values) };
  const { dueDay, dueTime, guide, ...rest } = parsed.data;
  const due = `${dueDay} ${dueTime}`;
  const now = splitMoment(new Date(), timezone);
  return {
    values,
    guide,
    row: { ...rest, dueAt: sql`(${due}::timestamp at time zone ${timezone})` },
    isPast: due <= `${now.day} ${now.time}`,
  };
}

/** An empty guide is saved too, because a guide that was there may have been cleared. */
const saveGuide = (tx: Transaction, assignmentId: string, batchId: string, guide: string | null) =>
  tx
    .insert(assignmentGuides)
    .values({ assignmentId, batchId, guide: guide ?? "" })
    .onConflictDoUpdate({ target: assignmentGuides.assignmentId, set: { guide: guide ?? "", updatedAt: new Date() } });

export async function createAssignment(slug: string, batchId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(batchId);
  const { values, problem, row, guide, isPast } = readAssignment(form, institute.timezone);
  if (problem) return problem;
  if (isPast) {
    return { error: "Check the highlighted fields.", fields: { dueDay: "Choose a time that is still to come." }, values };
  }
  const id = randomUUID();
  try {
    await asUser(user.id, async (tx) => {
      const [batch] = await tx
        .select({ branchId: batches.branchId })
        .from(batches)
        .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
      if (!batch) notFound();
      await tx.insert(assignments).values({
        ...row, id, instituteId: institute.id, branchId: batch.branchId, batchId, createdBy: user.id,
      });
      await saveGuide(tx, id, batchId, guide);
    });
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  redirect(`/i/${slug}/assignments/${id}`);
}

export async function updateAssignment(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  const { values, problem, row, guide } = readAssignment(form, institute.timezone);
  if (problem) return problem;
  try {
    const changed = await asUser(user.id, async (tx) => {
      const [saved] = await tx
        .update(assignments)
        .set(row)
        .where(and(eq(assignments.id, id), eq(assignments.instituteId, institute.id)))
        .returning({ batchId: assignments.batchId });
      if (saved) await saveGuide(tx, id, saved.batchId, guide);
      return saved;
    });
    if (!changed) return { error: "You cannot change this assignment.", values };
  } catch (error) {
    return refused(error, values, taken);
  }
  refresh(slug);
  redirect(`/i/${slug}/assignments/${id}`);
}

export async function setAssignmentActive(slug: string, id: string, isActive: boolean) {
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  await asUser(user.id, (tx) =>
    tx
      .update(assignments)
      .set({ isActive })
      .where(and(eq(assignments.id, id), eq(assignments.instituteId, institute.id))),
  );
  refresh(slug);
}

async function change(slug: string, id: string, statement: ReturnType<typeof sql>, values?: Record<string, string>) {
  const { user } = await requireInstitute(slug);
  requireId(id);
  try {
    await asUser(user.id, (tx) => tx.execute(statement));
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  return {};
}

export const removeFile = async (slug: string, id: string): Promise<FormState> =>
  change(slug, id, sql`select remove_assignment_file(${id})`);

export async function handIn(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const values = formValues(form);
  const parsed = answerForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return change(slug, id, sql`select hand_in_work(${id}, ${parsed.data.answer})`, values);
}

export const takeBack = async (slug: string, id: string): Promise<FormState> =>
  change(slug, id, sql`select take_back_work(${id})`);

/** Saves marks, or asks for the work again, and opens the next student who is waiting. */
async function mark(
  slug: string, id: string, membershipId: string, seen: string | null,
  values: Record<string, string>, marks: number | null, feedback: string | null, scores: number[] | null = null,
): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(id);
  requireId(membershipId);
  let next: string | undefined;
  try {
    next = await asUser(user.id, async (tx) => {
      await tx.execute(sql`select mark_work(${id}, ${membershipId}, ${marks}, ${feedback}, ${seen}::timestamptz, ${sql.param(scores)}::numeric[])`);
      const [waiting] = await tx
        .select({ membershipId: submissions.membershipId })
        .from(submissions)
        .where(and(eq(submissions.assignmentId, id), eq(submissions.status, "handed_in"), ne(submissions.membershipId, membershipId)))
        .orderBy(asc(submissions.handedInAt))
        .limit(1);
      return waiting?.membershipId;
    });
  } catch (error) {
    return refused(error, values, { marks_too_high: ["marks", "This is more than the highest marks."] });
  }
  refresh(slug);
  redirect(`/i/${slug}/assignments/${id}${next ? `/students/${next}` : ""}`);
}

export async function giveMarks(
  slug: string, id: string, membershipId: string, seen: string | null, _state: FormState, form: FormData,
): Promise<FormState> {
  const values = formValues(form);
  const count = Object.keys(values).filter((name) => /^score\d+$/.test(name)).length;
  if (count > 0) {
    const parsed = scoresForm(count).safeParse(values);
    if (!parsed.success) return invalid(parsed.error, values);
    const { scores, feedback } = parsed.data;
    return mark(slug, id, membershipId, seen, values, 0, feedback, scores);
  }
  const parsed = markForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return mark(slug, id, membershipId, seen, values, parsed.data.marks, parsed.data.feedback);
}

export async function askAgain(
  slug: string, id: string, membershipId: string, seen: string | null, _state: FormState, form: FormData,
): Promise<FormState> {
  const values = formValues(form);
  const parsed = redoForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return mark(slug, id, membershipId, seen, values, null, parsed.data.feedback);
}

const checkProblems: Record<string, string> = {
  ai_off: "The AI assistant is turned off. The owner can turn it on in the settings.",
  ai_limit: "Your institute has used all checks of this month. You can still give marks yourself.",
};

/** Asks the assistant to look at one student's work, or at all work that waits for marks. */
export async function checkWithAi(slug: string, id: string, membershipId: string | null): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(id);
  if (membershipId !== null) requireId(membershipId);
  try {
    await asUser(user.id, (tx) => tx.execute(sql`select request_checks(${id}, ${membershipId}, ${env().AI_CHECKS_PER_MONTH})`));
  } catch (error) {
    const problem = checkProblems[databaseError(error)?.message ?? ""];
    if (problem) return { error: problem };
    return rejected(error, {});
  }
  refresh(slug);
  return {};
}
