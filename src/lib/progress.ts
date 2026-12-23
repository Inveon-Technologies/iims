import "server-only";
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { batches, certificates, courses, memberships } from "@/db/schema";
import { earnedBadges } from "./badges";
import { loadProgress } from "./teaching";

/** What earns points. The numbers here are the ones that are counted below. */
export const pointRules = [
  ["Each class you attend", "10"],
  ["Each assignment handed in on time", "10"],
  ["Each assignment handed in late", "5"],
  ["Marks for an assignment", "up to 10"],
  ["Each online quiz you take", "5"],
  ["Marks for a quiz", "up to 15"],
  ["Marks for an exam on paper", "up to 20"],
] as const;

type Row = { kind: "class" | "assignment" | "quiz" | "exam"; id: string; name: string; batch_id: string; at: Date; points: number; marks: number | null; highest: number | null; on_time: boolean };

/**
 * Everything that counts for a student. Points are worked out each time from what really
 * happened, so a corrected mark corrects them too. Marks count only once the student may see them.
 */
async function loadEvents(tx: Transaction, memberIds: string[], batchId?: string): Promise<Row[]> {
  const mine = sql`membership_id = any(${sql.param(memberIds)}::uuid[])`;
  const here = (table: string) => (batchId ? sql`and ${sql.raw(table)}.batch_id = ${batchId}` : sql``);
  const { rows } = await tx.execute<Omit<Row, "at"> & { at: string }>(sql`
    select 'class' as kind, s.id, '' as name, a.batch_id, s.created_at as at, 10::float8 as points, null::float8 as marks, null::float8 as highest, false as on_time
      from attendance a join class_sessions s on s.id = a.session_id
      where a.${mine} and a.status = 'present' ${here("a")}
    union all
    select 'assignment', w.id, w.name, s.batch_id, s.handed_in_at,
        (case when s.is_late then 5 else 10 end + coalesce(round(10 * s.marks / w.max_marks), 0))::float8,
        s.marks::float8, w.max_marks::float8, not s.is_late
      from submissions s join assignments w on w.id = s.assignment_id
      where s.${mine} and w.is_active and s.handed_in_at is not null and s.status in ('handed_in', 'returned') ${here("s")}
    union all
    select 'quiz', q.id, q.name, a.batch_id, a.started_at,
        (5 + greatest(0, round(15 * m.marks / nullif(h.marks, 0))))::float8, m.marks::float8, h.marks::float8, false
      from attempts a join quizzes q on q.id = a.quiz_id
      cross join lateral (select coalesce(sum(x.marks), 0) as marks from answer_marks x where x.attempt_id = a.id) m
      cross join lateral (
        select coalesce(case when q.draw is null then sum(x.marks) else min(x.marks) * q.draw end, 0) as marks from quiz_questions x where x.quiz_id = q.id
      ) h
      where a.${mine} and q.is_active and (q.released_at is not null or (q.auto_release and q.closes_at < now())) ${here("a")}
    union all
    select 'exam', q.id, q.name, p.batch_id, q.opens_at,
        round(20 * p.marks / q.paper_marks)::float8, p.marks::float8, q.paper_marks::float8, false
      from paper_results p join quizzes q on q.id = p.quiz_id
      where p.${mine} and q.is_active and q.released_at is not null and p.marks is not null ${here("p")}
    order by at desc
  `);
  return rows.map((row) => ({ ...row, at: new Date(row.at) }));
}

/** One student in one batch, or everything of the signed-in student when no batch is given. */
export async function loadStudentProgress(tx: Transaction, instituteId: string, memberIds: string[], timeZone: string, batchId?: string) {
  const ids = sql`${sql.param(memberIds)}::uuid[]`;
  const events = await loadEvents(tx, memberIds, batchId);
  const { rows: presence } = await tx.execute<{ present: number; total: number }>(sql`
    select count(*) filter (where status = 'present')::int as present, count(*) filter (where status <> 'waiting')::int as total
    from attendance where membership_id = any(${ids}) ${batchId ? sql`and batch_id = ${batchId}` : sql``}
  `);
  const syllabus = await loadProgress(tx, instituteId);
  const joined = await tx
    .selectDistinct({ id: batches.id, name: batches.name, course: courses.name })
    .from(batches)
    .innerJoin(courses, eq(courses.id, batches.courseId))
    .where(
      batchId
        ? eq(batches.id, batchId)
        : sql`${batches.id} in (select bm.batch_id from batch_members bm where bm.is_active and bm.membership_id = any(${ids}))`,
    )
    .orderBy(asc(batches.name));
  const given = await tx
    .select()
    .from(certificates)
    .where(inArray(certificates.membershipId, memberIds))
    .orderBy(desc(certificates.issuedOn));

  const marked = events.filter((event) => event.marks !== null && event.highest).map((event) => ({
    ...event, marks: event.marks!, highest: event.highest!, percent: Math.max(0, Math.round((event.marks! / event.highest!) * 100)),
  }));
  const month = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" });
  const byMonth = new Map<string, number[]>();
  for (const event of marked) byMonth.set(month.format(event.at), [...(byMonth.get(month.format(event.at)) ?? []), event.percent]);
  const points = events.reduce((sum, event) => sum + event.points, 0);
  return {
    points,
    badges: earnedBadges({
      classes: events.filter((event) => event.kind === "class").length, attendance: presence[0],
      onTime: events.filter((event) => event.on_time).length, percents: marked.map((event) => event.percent), points,
    }),
    presence: presence[0],
    marked,
    months: [...byMonth]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-6)
      .map(([key, percents]) => ({ key, count: percents.length, percent: Math.round(percents.reduce((sum, value) => sum + value, 0) / percents.length) })),
    batches: joined.map((batch) => ({ ...batch, ...(syllabus.get(batch.id) ?? { done: 0, total: 0 }) })),
    certificates: batchId ? given.filter((certificate) => certificate.batchId === batchId) : given,
  };
}
export type StudentProgress = Awaited<ReturnType<typeof loadStudentProgress>>;

export const ownStudentIds = async (tx: Transaction, instituteId: string, userId: string) =>
  (
    await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(sql`${memberships.instituteId} = ${instituteId} and ${memberships.userId} = ${userId} and ${memberships.role} = 'student'`)
  ).map(({ id }) => id);
