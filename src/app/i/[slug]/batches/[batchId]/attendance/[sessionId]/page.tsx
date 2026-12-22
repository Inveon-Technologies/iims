import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Evidence } from "@/components/evidence";
import { LiveCode } from "@/components/live-code";
import { Badge, Button, ButtonLink, Card, Notice, PageTitle, RowButton } from "@/components/ui";
import { asUser } from "@/db";
import { attendance, batches, batchRoster, classSessions } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { formatDay, today } from "@/lib/teaching";
import { approveClear, closeClass, markStudent } from "../../../../attendance/actions";

export const metadata: Metadata = { title: "Class attendance" };

export default async function ClassPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/attendance/[sessionId]">) {
  const { slug, batchId, sessionId } = await params;
  const { user, institute } = await requireStaff(slug);
  requireId(batchId);
  requireId(sessionId);
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ session: classSessions, batch: batches.name })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .where(and(eq(classSessions.id, sessionId), eq(classSessions.batchId, batchId), eq(classSessions.instituteId, institute.id)));
    if (!found) return null;
    return {
      ...found,
      marks: await tx.select().from(attendance).where(eq(attendance.sessionId, sessionId)).orderBy(asc(attendance.name)),
      roster: await tx
        .select({ id: batchRoster.membershipId, name: batchRoster.name })
        .from(batchRoster)
        .where(and(eq(batchRoster.batchId, batchId), eq(batchRoster.role, "student")))
        .orderBy(asc(batchRoster.name)),
    };
  });
  if (!data) notFound();
  const { session, batch, marks, roster } = data;
  const isToday = session.heldOn === today(institute.timezone).date;
  const open = !session.closedAt;
  const waiting = marks.filter((mark) => mark.status === "waiting");
  const clear = waiting.filter((mark) => mark.flags.every((flag) => flag === "late"));
  const present = marks.filter((mark) => mark.status === "present").length;
  const marked = new Set(marks.map((mark) => mark.membershipId));
  const missing = open ? roster.filter((student) => !marked.has(student.id)) : [];

  const button = (membershipId: string, name: string, status: "present" | "absent", label: string) => (
    <form action={markStudent.bind(null, slug, session.id, membershipId, status)}>
      <RowButton aria-label={`${label} ${name}`}>{label}</RowButton>
    </form>
  );

  return (
    <>
      <PageTitle title={`${batch}, ${formatDay(session.heldOn)}`}>
        <ButtonLink href={`/i/${slug}/batches/${batchId}/attendance`} variant="secondary">All classes</ButtonLink>
      </PageTitle>
      <div className={`grid items-start gap-6 ${open && isToday ? "lg:grid-cols-2" : "max-w-3xl"}`}>
        {open && isToday && (
          <Card className="text-center">
            <LiveCode source={`/i/${slug}/code/class/${session.id}`} label="QR code for this class" />
            <p className="mt-3">Scan with your phone camera to mark your attendance</p>
            <p className="text-sm text-stone-600">The code changes every 10 seconds</p>
          </Card>
        )}
        <div className="space-y-6">
          <Card>
            <p className="text-lg font-semibold tabular-nums">
              {present} present{waiting.length > 0 && `, ${waiting.length} waiting`}
            </p>
            {open && !isToday && (
              <div className="mt-3"><Notice tone="info">This class was not finished. Mark the students by hand, then finish it.</Notice></div>
            )}
            <div className="mt-4 flex flex-wrap items-start gap-3">
              {clear.length > 0 && (
                <form action={approveClear.bind(null, slug, session.id)}>
                  <Button>Approve {clear.length} with nothing unusual</Button>
                </form>
              )}
              {open && waiting.length === 0 && (
                <div>
                  <ActionForm action={closeClass.bind(null, slug, session.id)} submit="Finish attendance" />
                  <p className="mt-2 text-sm text-stone-600">
                    {missing.length > 0 ? `${missing.length} not marked will be absent.` : "Everyone is marked."}
                  </p>
                </div>
              )}
            </div>
          </Card>
          {waiting.length > 0 && (
            <Card>
              <h2 className="text-lg font-bold">Waiting for you</h2>
              <ul className="divide-y divide-stone-200">
                {waiting.map((mark) => (
                  <li key={mark.id} className="py-3">
                    <p className="font-medium">{mark.name}</p>
                    <Evidence slug={slug} {...mark} />
                    <div className="flex gap-6">
                      {button(mark.membershipId, mark.name, "present", "Approve")}
                      {button(mark.membershipId, mark.name, "absent", "Decline")}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card>
            <h2 className="text-lg font-bold">Students</h2>
            <ul className="divide-y divide-stone-200">
              {marks.filter((mark) => mark.status !== "waiting").map((mark) => (
                <li key={mark.id} className="flex items-center justify-between gap-3 py-1">
                  <span>
                    {mark.name} <Badge muted={mark.status === "absent"}>{mark.status === "present" ? "Present" : "Absent"}</Badge>
                  </span>
                  {mark.status === "present"
                    ? button(mark.membershipId, mark.name, "absent", "Mark absent")
                    : button(mark.membershipId, mark.name, "present", "Mark present")}
                </li>
              ))}
              {missing.map((student) => (
                <li key={student.id} className="flex items-center justify-between gap-3 py-1">
                  {student.name}
                  <span className="flex gap-5">
                    {button(student.id, student.name, "present", "Mark present")}
                    {button(student.id, student.name, "absent", "Mark absent")}
                  </span>
                </li>
              ))}
            </ul>
            {marks.length === 0 && missing.length === 0 && <p className="mt-2 text-stone-700">No students in this batch yet.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
