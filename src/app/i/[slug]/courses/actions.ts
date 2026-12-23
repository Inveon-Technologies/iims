"use server";

import { and, asc, eq, max, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import type { Transaction } from "@/db/as-user";
import { chapters, courses, courseSubjects, subjects, topics } from "@/db/schema";
import { requireId, requireOwner } from "@/lib/access";
import { copyCourseForm, courseForm, formValues, invalid, itemForm, itemListForm, subjectForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

const taken: Parameters<typeof rejected>[2] = {
  courses_institute_id_name_key: ["name", "Another course already has this name."],
  subjects_institute_id_name_key: ["name", "Another subject already has this name."],
};

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

export async function createCourse(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = courseForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  let id: string;
  try {
    [{ id }] = await asUser(user.id, (tx) =>
      tx.insert(courses).values({ ...parsed.data, instituteId: institute.id }).returning({ id: courses.id }),
    );
  } catch (error) {
    return rejected(error, values, taken);
  }
  redirect(`/i/${slug}/courses/${id}`);
}

export async function copyCourse(slug: string, courseId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireOwner(slug);
  requireId(courseId);
  const values = formValues(form);
  const parsed = copyCourseForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  let id: string;
  try {
    const { rows } = await asUser(user.id, (tx) =>
      tx.execute<{ id: string }>(sql`select copy_course(${courseId}, ${parsed.data.name}, ${parsed.data.separate}) as id`),
    );
    id = rows[0].id;
  } catch (error) {
    return rejected(error, values, taken);
  }
  revalidatePath(`/i/${slug}`, "layout");
  redirect(`/i/${slug}/courses/${id}`);
}

export async function updateCourse(
  slug: string,
  courseId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = courseForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, (tx) =>
      tx
        .update(courses)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(courses.id, courseId), eq(courses.instituteId, institute.id))),
    );
  } catch (error) {
    return rejected(error, values, taken);
  }
  refresh(slug);
  return { success: "Course saved." };
}

export async function setCourseActive(slug: string, courseId: string, isActive: boolean) {
  const { user, institute } = await requireOwner(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(courses)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(courses.id, courseId), eq(courses.instituteId, institute.id))),
  );
  refresh(slug);
}

async function linkSubject(tx: Transaction, instituteId: string, courseId: string, subjectId: string) {
  const [last] = await tx
    .select({ position: max(courseSubjects.position) })
    .from(courseSubjects)
    .where(eq(courseSubjects.courseId, courseId));
  const position = (last.position ?? 0) + 1;
  await tx
    .insert(courseSubjects)
    .values({ instituteId, courseId, subjectId, position })
    .onConflictDoUpdate({
      target: [courseSubjects.courseId, courseSubjects.subjectId],
      set: { isActive: true, position, updatedAt: new Date() },
    });
}

/** Adds a brand new subject to a course. */
export async function createSubject(
  slug: string,
  courseId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = subjectForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  let id = "";
  try {
    await asUser(user.id, async (tx) => {
      [{ id }] = await tx
        .insert(subjects)
        .values({ ...parsed.data, instituteId: institute.id })
        .returning({ id: subjects.id });
      await linkSubject(tx, institute.id, courseId, id);
    });
  } catch (error) {
    return rejected(error, values, taken);
  }
  redirect(`/i/${slug}/courses/subjects/${id}`);
}

/** Adds a subject that other courses may already use. */
export async function addSubject(slug: string, courseId: string, form: FormData) {
  const { user, institute } = await requireOwner(slug);
  await asUser(user.id, (tx) => linkSubject(tx, institute.id, courseId, String(form.get("subjectId"))));
  refresh(slug);
}

export async function removeSubject(slug: string, linkId: string) {
  const { user, institute } = await requireOwner(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(courseSubjects)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(courseSubjects.id, linkId), eq(courseSubjects.instituteId, institute.id))),
  );
  refresh(slug);
}

export async function renameSubject(
  slug: string,
  subjectId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = subjectForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, (tx) =>
      tx
        .update(subjects)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(subjects.id, subjectId), eq(subjects.instituteId, institute.id))),
    );
  } catch (error) {
    return rejected(error, values, taken);
  }
  refresh(slug);
  return { success: "Subject saved." };
}

export async function addChapters(
  slug: string,
  subjectId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = itemListForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, async (tx) => {
    const [last] = await tx
      .select({ position: max(chapters.position) })
      .from(chapters)
      .where(eq(chapters.subjectId, subjectId));
    await tx.insert(chapters).values(
      parsed.data.names.map((name, index) => ({
        instituteId: institute.id,
        subjectId,
        name,
        position: (last.position ?? 0) + index + 1,
      })),
    );
  });
  refresh(slug);
  return { success: "Added." };
}

export async function addTopics(
  slug: string,
  subjectId: string,
  chapterId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = itemListForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, async (tx) => {
    const [last] = await tx
      .select({ position: max(topics.position) })
      .from(topics)
      .where(eq(topics.chapterId, chapterId));
    await tx.insert(topics).values(
      parsed.data.names.map((name, index) => ({
        instituteId: institute.id,
        subjectId,
        chapterId,
        name,
        position: (last.position ?? 0) + index + 1,
      })),
    );
  });
  refresh(slug);
  return { success: "Added." };
}

type Item = { kind: "chapter" | "topic"; id: string };
const itemTable = { chapter: chapters, topic: topics };

/** Renames a chapter or topic and moves it to the chosen place among its neighbours. */
export async function updateItem(slug: string, item: Item, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  const values = formValues(form);
  const parsed = itemForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const table = itemTable[item.kind];

  const saved = await asUser(user.id, async (tx) => {
    const [changed] = await tx
      .update(table)
      .set({ name: parsed.data.name, updatedAt: new Date() })
      .where(and(eq(table.id, item.id), eq(table.instituteId, institute.id)))
      .returning();
    if (!changed) return false;
    const neighbours =
      "chapterId" in changed
        ? eq(topics.chapterId, changed.chapterId as string)
        : eq(chapters.subjectId, changed.subjectId);
    const rows = await tx
      .select({ id: table.id, position: table.position })
      .from(table)
      .where(and(neighbours, eq(table.isActive, true)))
      .orderBy(asc(table.position));
    const order = rows.filter((row) => row.id !== item.id);
    order.splice(parsed.data.place - 1, 0, { id: item.id, position: 0 });
    const before = new Map(rows.map((row) => [row.id, row.position]));
    for (const [index, row] of order.entries()) {
      if (before.get(row.id) === index + 1) continue;
      await tx.update(table).set({ position: index + 1, updatedAt: new Date() }).where(eq(table.id, row.id));
    }
    return true;
  });
  if (!saved) return { error: "This was changed by someone else. Reload the page.", values };
  refresh(slug);
  return { success: "Saved." };
}

export async function removeItem(slug: string, item: Item) {
  const { user, institute } = await requireOwner(slug);
  const table = itemTable[item.kind];
  await asUser(user.id, (tx) =>
    tx
      .update(table)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(table.id, item.id), eq(table.instituteId, institute.id))),
  );
  refresh(slug);
}
