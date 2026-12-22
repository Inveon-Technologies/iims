import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { batches, chapters, courseSubjects, subjects, topics } from "@/db/schema";
import { weekdays } from "./roles";

/** Today's date and ISO weekday where the institute is, not where the server is. */
export function today(timezone: string, now = new Date()) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, dateStyle: "short" }).format(now);
  return { date, weekday: new Date(`${date}T00:00:00Z`).getUTCDay() || 7 };
}

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const time = (value: string) => clock.format(new Date(`1970-01-01T${value}Z`));
const dayFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

/** A calendar date such as 2027-01-04, which has no time zone. */
export const formatDay = (value: string) => dayFormat.format(new Date(`${value}T00:00:00Z`));

export function formatTimes({ startsAt, endsAt }: { startsAt: string; endsAt: string }) {
  return `${time(startsAt)} to ${time(endsAt)}`;
}

export function formatDays(days: number[]) {
  return [...days].sort().map((day) => weekdays[day - 1]).join(", ");
}

export type Progress = { done: number; total: number };

/** Completed and total topics of every batch the person may see. */
export async function loadProgress(tx: Transaction, instituteId: string): Promise<Map<string, Progress>> {
  const { rows } = await tx.execute<{ id: string; done: number; total: number }>(sql`
    select b.id, count(t.id)::int as total, count(p.completed_on)::int as done
    from batches b
    join course_subjects cs on cs.course_id = b.course_id and cs.is_active
    join chapters c on c.subject_id = cs.subject_id and c.is_active
    join topics t on t.chapter_id = c.id and t.is_active
    left join topic_progress p on p.batch_id = b.id and p.topic_id = t.id
    where b.institute_id = ${instituteId}
    group by b.id
  `);
  return new Map(rows.map(({ id, done, total }) => [id, { done, total }]));
}

/** The subjects of a course in order, each with its chapters and topics in order. */
export async function loadSyllabus(tx: Transaction, courseId: string) {
  const rows = await tx
    .select({
      linkId: courseSubjects.id,
      subjectId: subjects.id,
      subject: subjects.name,
      chapterId: chapters.id,
      chapter: chapters.name,
      topicId: topics.id,
      topic: topics.name,
    })
    .from(courseSubjects)
    .innerJoin(subjects, eq(subjects.id, courseSubjects.subjectId))
    .leftJoin(chapters, and(eq(chapters.subjectId, subjects.id), eq(chapters.isActive, true)))
    .leftJoin(topics, and(eq(topics.chapterId, chapters.id), eq(topics.isActive, true)))
    .where(and(eq(courseSubjects.courseId, courseId), eq(courseSubjects.isActive, true)))
    .orderBy(asc(courseSubjects.position), asc(chapters.position), asc(topics.position));

  type Chapter = { id: string; name: string; topics: { id: string; name: string }[] };
  const result: { id: string; linkId: string; name: string; chapters: Chapter[] }[] = [];
  for (const row of rows) {
    let subject = result.at(-1);
    if (subject?.id !== row.subjectId) {
      result.push((subject = { id: row.subjectId, linkId: row.linkId, name: row.subject, chapters: [] }));
    }
    if (!row.chapterId) continue;
    let chapter = subject!.chapters.at(-1);
    if (chapter?.id !== row.chapterId) {
      subject!.chapters.push((chapter = { id: row.chapterId, name: row.chapter!, topics: [] }));
    }
    if (row.topicId) chapter!.topics.push({ id: row.topicId, name: row.topic! });
  }
  return result;
}

export type Batch = typeof batches.$inferSelect;

export const hasClassOn = (batch: Batch, { date, weekday }: ReturnType<typeof today>) =>
  batch.isActive &&
  batch.weekdays.includes(weekday) &&
  batch.startsOn <= date &&
  (batch.endsOn === null || batch.endsOn >= date);
