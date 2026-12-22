"use server";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db";
import type { Transaction } from "@/db/as-user";
import { attendance, batches, classQuestions, classSessions, liveClasses, liveClassLinks } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import {
  classAnswerForm, classFeedbackForm, classQuestionForm, formValues, invalid, liveClassForm, type FormState,
} from "@/lib/forms";
import { refused } from "@/lib/live-classes";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

function readClass(form: FormData, timezone: string) {
  const values = formValues(form);
  const parsed = liveClassForm.safeParse(values);
  if (!parsed.success) return { values, problem: invalid(parsed.error, values) };
  const { day, startTime, endTime, link, weeks, ...rest } = parsed.data;
  const at = (time: string, week: number) =>
    sql`((${`${day} ${time}`}::timestamp + make_interval(weeks => ${week}::int)) at time zone ${timezone})`;
  return { values, link, weeks, row: (week = 0) => ({ ...rest, startsAt: at(startTime, week), endsAt: at(endTime, week) }) };
}

const saveLink = (tx: Transaction, classId: string, batchId: string, link: string) =>
  tx.insert(liveClassLinks).values({ classId, batchId, link }).onConflictDoUpdate({ target: liveClassLinks.classId, set: { link } });

export async function planClass(slug: string, batchId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(batchId);
  const { values, problem, link, weeks, row } = readClass(form, institute.timezone);
  if (problem) return problem;
  const ids = Array.from({ length: weeks }, () => randomUUID());
  try {
    await asUser(user.id, async (tx) => {
      const [batch] = await tx
        .select({ branchId: batches.branchId })
        .from(batches)
        .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
      if (!batch) notFound();
      const base = { instituteId: institute.id, branchId: batch.branchId, batchId, createdBy: user.id };
      await tx.insert(liveClasses).values(ids.map((id, week) => ({ ...row(week), ...base, id })));
      if (link) await tx.insert(liveClassLinks).values(ids.map((classId) => ({ classId, batchId, link })));
    });
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  redirect(weeks === 1 ? `/i/${slug}/live/${ids[0]}` : `/i/${slug}/live`);
}

export async function updateClass(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  const { values, problem, link, row } = readClass(form, institute.timezone);
  if (problem) return problem;
  try {
    const saved = await asUser(user.id, async (tx) => {
      const [changed] = await tx
        .update(liveClasses)
        .set({ ...row(), updatedAt: new Date() })
        .where(and(eq(liveClasses.id, id), eq(liveClasses.instituteId, institute.id)))
        .returning({ batchId: liveClasses.batchId });
      if (changed && link) await saveLink(tx, id, changed.batchId, link);
      return changed;
    });
    if (!saved) return { error: "You cannot change this class.", values };
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  redirect(`/i/${slug}/live/${id}`);
}

export async function setClassActive(slug: string, id: string, isActive: boolean): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  await asUser(user.id, (tx) =>
    tx.update(liveClasses).set({ isActive, updatedAt: new Date() }).where(and(eq(liveClasses.id, id), eq(liveClasses.instituteId, institute.id))),
  );
  refresh(slug);
  return {};
}

/** Notes that the student came, and opens the class. */
export async function joinClass(slug: string, id: string): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(id);
  let link: string;
  try {
    const { rows } = await asUser(user.id, (tx) => tx.execute<{ link: string }>(sql`select join_live_class(${id}) as link`));
    link = rows[0].link;
  } catch (error) {
    return refused(error);
  }
  redirect(link);
}

async function call(slug: string, statement: ReturnType<typeof sql>, values: Record<string, string>, success: string): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  try {
    await asUser(user.id, (tx) => tx.execute(statement));
  } catch (error) {
    return refused(error, values);
  }
  refresh(slug);
  return { success };
}

export async function askQuestion(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  requireId(id);
  const values = formValues(form);
  const parsed = classQuestionForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return call(slug, sql`select ask_in_class(${id}, ${parsed.data.body})`, values, "Your question is sent.");
}

export async function giveFeedback(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  requireId(id);
  const values = formValues(form);
  const parsed = classFeedbackForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const state = await call(slug, sql`select give_class_feedback(${id}, ${parsed.data.stars}, ${parsed.data.comment})`, values, "Thank you. Your feedback is saved.");
  return { ...state, values };
}

async function changeQuestion(slug: string, id: string, change: { answer?: string; isActive?: boolean }) {
  const { user } = await requireInstitute(slug);
  requireId(id);
  const { rowCount } = await asUser(user.id, (tx) => tx.update(classQuestions).set(change).where(eq(classQuestions.id, id)));
  refresh(slug);
  return rowCount ? {} : { error: "You cannot change this question." };
}

export async function answerQuestion(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const values = formValues(form);
  const parsed = classAnswerForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return { ...(await changeQuestion(slug, id, { answer: parsed.data.answer })), values };
}

export const setQuestionShown = async (slug: string, id: string, isActive: boolean): Promise<FormState> =>
  changeQuestion(slug, id, { isActive });

/** Marks the ticked students present today. The others stay open until the teacher closes attendance. */
export async function recordPresent(slug: string, id: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  const chosen = z.array(z.uuid()).max(1000).safeParse(form.getAll("present"));
  if (!chosen.success || chosen.data.length === 0) return { error: "Tick at least one student." };
  try {
    const saved = await asUser(user.id, async (tx) => {
      const [lesson] = await tx.select().from(liveClasses).where(and(eq(liveClasses.id, id), eq(liveClasses.instituteId, institute.id)));
      if (!lesson) notFound();
      const base = { instituteId: institute.id, branchId: lesson.branchId, batchId: lesson.batchId };
      await tx.insert(classSessions).values(base).onConflictDoNothing();
      const [session] = await tx
        .select()
        .from(classSessions)
        .where(
          and(eq(classSessions.batchId, lesson.batchId), sql`${classSessions.heldOn} = (now() at time zone ${institute.timezone})::date`),
        );
      if (session.closedAt) return false;
      for (const membershipId of chosen.data) {
        await tx
          .insert(attendance)
          .values({ ...base, sessionId: session.id, membershipId, method: "manual", status: "present" })
          .onConflictDoUpdate({ target: [attendance.sessionId, attendance.membershipId], set: { status: "present" } });
      }
      return true;
    });
    if (!saved) return { error: "Attendance of this day is closed already. Correct it on the attendance page." };
  } catch (error) {
    return refused(error);
  }
  refresh(slug);
  return { success: `${chosen.data.length === 1 ? "1 student is" : `${chosen.data.length} students are`} marked present today.` };
}
