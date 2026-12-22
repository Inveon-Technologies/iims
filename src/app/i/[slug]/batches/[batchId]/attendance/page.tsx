import type { Metadata } from "next";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PAGE_SIZE, Pages, readPage } from "@/components/list-tools";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { attendance, batches, batchRoster, classSessions } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { formatDay, today } from "@/lib/teaching";
import { openClass } from "../../../attendance/actions";

export const metadata: Metadata = { title: "Batch attendance" };

export default async function BatchAttendancePage({ params, searchParams }: PageProps<"/i/[slug]/batches/[batchId]/attendance">) {
  const { slug, batchId } = await params;
  const { user, institute } = await requireStaff(slug);
  requireId(batchId);
  const page = readPage((await searchParams).page);
  const { date } = today(institute.timezone);
  const present = sql<number>`count(*) filter (where ${attendance.status} = 'present')::int`;
  const data = await asUser(user.id, async (tx) => {
    const [batch] = await tx.select().from(batches).where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
    if (!batch) return null;
    return {
      batch,
      current: (
        await tx.select({ id: classSessions.id }).from(classSessions)
          .where(and(eq(classSessions.batchId, batchId), eq(classSessions.heldOn, date)))
      )[0],
      sessions: await tx
        .select({ session: classSessions, present, total: count(attendance.id) })
        .from(classSessions)
        .leftJoin(attendance, eq(attendance.sessionId, classSessions.id))
        .where(eq(classSessions.batchId, batchId))
        .groupBy(classSessions.id)
        .orderBy(desc(classSessions.heldOn))
        .limit(PAGE_SIZE + 1)
        .offset((page - 1) * PAGE_SIZE),
      students: await tx
        .select({ id: batchRoster.membershipId, name: batchRoster.name, present, total: sql<number>`count(${attendance.id}) filter (where ${attendance.status} <> 'waiting')::int` })
        .from(batchRoster)
        .leftJoin(attendance, and(eq(attendance.membershipId, batchRoster.membershipId), eq(attendance.batchId, batchId)))
        .where(and(eq(batchRoster.batchId, batchId), eq(batchRoster.role, "student")))
        .groupBy(batchRoster.membershipId, batchRoster.name)
        .orderBy(asc(batchRoster.name)),
    };
  });
  if (!data) notFound();
  const { batch, current, sessions, students } = data;

  return (
    <>
      <PageTitle title={`Attendance of ${batch.name}`}>
        <ButtonLink href={`/i/${slug}/batches/${batchId}`} variant="secondary">Back to the batch</ButtonLink>
      </PageTitle>
      {current ? (
        <ButtonLink href={`/i/${slug}/batches/${batchId}/attendance/${current.id}`}>Today&apos;s class</ButtonLink>
      ) : (
        batch.isActive && <ActionForm action={openClass.bind(null, slug, batchId)} submit="Take attendance now" />
      )}
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-lg font-bold">Classes</h2>
          {sessions.length === 0 && <p className="mt-2 text-stone-700">No attendance taken yet.</p>}
          <ul className="divide-y divide-stone-200">
            {sessions.slice(0, PAGE_SIZE).map(({ session, present, total }) => (
              <li key={session.id} className="flex items-center justify-between gap-3 py-3">
                <Link href={`/i/${slug}/batches/${batchId}/attendance/${session.id}`} className="underline">{formatDay(session.heldOn)}</Link>
                <span className="flex items-center gap-2 text-sm tabular-nums">
                  {!session.closedAt && <Badge>Not finished</Badge>}
                  {present} of {total} present
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="text-lg font-bold">Students</h2>
          {students.length === 0 && <p className="mt-2 text-stone-700">No students in this batch yet.</p>}
          <ul className="divide-y divide-stone-200">
            {students.map((student) => (
              <li key={student.id} className="flex items-center justify-between gap-3 py-3">
                {student.name}
                <span className="text-sm text-stone-600 tabular-nums">
                  {student.total === 0 ? "No classes yet" : `${Math.round((student.present / student.total) * 100)}%, ${student.present} of ${student.total}`}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Pages page={page} hasMore={sessions.length > PAGE_SIZE} />
    </>
  );
}
