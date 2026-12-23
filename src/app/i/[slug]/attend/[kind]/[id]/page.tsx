import type { Metadata } from "next";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ConfirmPresence } from "@/components/confirm-presence";
import { Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { attendance, batches, branches, classSessions, memberPhones, memberships, staffPunches } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { env } from "@/lib/env";
import { isCurrentCode, issueTicket, type Place } from "@/lib/live-code";
import { phoneLockOptions } from "@/lib/phone-lock";
import { today } from "@/lib/teaching";
import { confirmPresence } from "../../../attendance/actions";

export const metadata: Metadata = { title: "Attendance" };

const statusWords = {
  waiting: "You are marked. Your teacher will approve it.",
  present: "You are present in this class.",
  absent: "You are marked absent. Talk to your teacher if this is wrong.",
};

/** Opens when someone scans the code of a class, or of a branch. */
export default async function AttendPage({ params, searchParams }: PageProps<"/i/[slug]/attend/[kind]/[id]">) {
  const { slug, kind, id } = await params;
  const { user, institute } = await requireInstitute(slug);
  requireId(id);
  if (kind !== "class" && kind !== "branch") notFound();
  const place: Place = { kind, id };
  const { date } = today(institute.timezone);

  const found = await asUser(user.id, async (tx) => {
    const mine = and(eq(memberships.userId, user.id), eq(memberships.instituteId, institute.id), eq(memberships.status, "active"));
    const phoneOf = async (membershipId: string) =>
      (
        await tx.select().from(memberPhones)
          .where(and(eq(memberPhones.membershipId, membershipId), eq(memberPhones.isActive, true)))
      )[0];
    if (kind === "class") {
      const [session] = await tx
        .select({ session: classSessions, batch: batches.name })
        .from(classSessions)
        .innerJoin(batches, eq(batches.id, classSessions.batchId))
        .where(and(eq(classSessions.id, id), eq(classSessions.instituteId, institute.id)));
      if (!session) return null;
      const [member] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(mine, eq(memberships.role, "student"), eq(memberships.branchId, session.session.branchId)));
      if (!member) return null;
      const [mark] = await tx
        .select({ status: attendance.status })
        .from(attendance)
        .where(and(eq(attendance.sessionId, id), eq(attendance.membershipId, member.id)));
      return {
        title: session.batch, membershipId: member.id, phone: await phoneOf(member.id), next: null,
        done: mark ? statusWords[mark.status] : session.session.closedAt || session.session.heldOn !== date ? "Attendance for this class is closed." : null,
      };
    }
    const [member] = await tx
      .select({ id: memberships.id, branch: branches.name })
      .from(memberships)
      .innerJoin(branches, eq(branches.id, memberships.branchId))
      .where(and(mine, inArray(memberships.role, ["teacher", "branch_admin", "team"]), eq(memberships.branchId, id)));
    if (!member) return null;
    const [last] = await tx
      .select({ kind: staffPunches.kind })
      .from(staffPunches)
      .where(and(eq(staffPunches.membershipId, member.id), eq(staffPunches.day, date), ne(staffPunches.status, "declined")))
      .orderBy(desc(staffPunches.punchedAt))
      .limit(1);
    const next = last?.kind === "in" ? ("out" as const) : ("in" as const);
    return {
      title: next === "in" ? `Start work at ${member.branch}` : `Finish work at ${member.branch}`,
      membershipId: member.id, phone: await phoneOf(member.id), next, done: null,
    };
  });
  if (!found) notFound();

  const { c } = await searchParams;
  const secret = env().AUTH_SECRET;
  const fresh = typeof c === "string" && isCurrentCode(secret, place, c);
  const ticket = fresh && !found.done ? issueTicket(secret, place, user.id) : null;
  return (
    <div className="mx-auto max-w-md">
      <PageTitle title={found.title} />
      {found.done ? (
        <Notice tone="info">{found.done}</Notice>
      ) : !ticket ? (
        <Notice tone="error">This code is no longer valid. Scan the code that is on the screen now.</Notice>
      ) : (
        <ConfirmPresence
          action={confirmPresence.bind(null, slug, place, found.membershipId, ticket, found.next)}
          lock={await phoneLockOptions(ticket, { id: found.membershipId, name: user.name }, found.phone)}
        />
      )}
    </div>
  );
}
