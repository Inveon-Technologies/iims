import type { Metadata } from "next";
import { and, asc, desc, eq, gte, inArray, lt, ne, or, sql } from "drizzle-orm";
import Link from "next/link";
import { z } from "zod";
import { ActionForm, FormCheckbox, FormField, FormSelect, RowForm } from "@/components/action-form";
import { Evidence } from "@/components/evidence";
import { ScanButton } from "@/components/scan-button";
import { Badge, Button, ButtonLink, Card, PageTitle, RowButton } from "@/components/ui";
import { asUser } from "@/db";
import type { Transaction } from "@/db/as-user";
import { attendance, batches, branches, classSessions, leaveRequests, memberDirectory, memberships, staffPunches, type StaffArea } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { formatMinutes, workedMinutes } from "@/lib/attendance";
import { addMonths } from "@/lib/money";
import { formatDay, today } from "@/lib/teaching";
import { addPunch, askLeave, decideLeave, decidePunches } from "./actions";
import { leaveLabels } from "@/lib/salaries";

export const metadata: Metadata = { title: "Attendance" };

type Punch = typeof staffPunches.$inferSelect;

const nextDay = (day: string, step: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + step);
  return date.toISOString().slice(0, 10);
};

export default async function AttendancePage({ params, searchParams }: PageProps<"/i/[slug]/attendance">) {
  const { slug } = await params;
  const { user, institute, roles, can, canIn, canManagePeople } = await requireInstitute(slug);
  const { date } = today(institute.timezone);
  const clock = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: institute.timezone });
  const isStaffMember = roles.some((role) => ["teacher", "branch_admin", "team"].includes(role));
  const context = { slug, userId: user.id, instituteId: institute.id, date, clock };
  return (
    <div className="space-y-10">
      <PageTitle title="Attendance">
        {canManagePeople && <ButtonLink href={`/i/${slug}/attendance/machines`} variant="secondary">Fingerprint machines</ButtonLink>}
      </PageTitle>
      {(!canManagePeople || roles.includes("branch_admin")) && <ScanButton />}
      {(can("salaries") || can("teaching")) && <BranchDay {...context} asked={(await searchParams).day} canIn={canIn} showStaff={can("salaries")} showClasses={can("teaching")} />}
      {can("salaries") && <Leave {...context} />}
      {isStaffMember && <OwnTimes {...context} />}
      {isStaffMember && <OwnLeave {...context} />}
      {roles.includes("student") && <OwnClasses {...context} />}
    </div>
  );
}

type Context = { slug: string; userId: string; instituteId: string; date: string; clock: Intl.DateTimeFormat };

/** For those who run a branch: the staff times and classes of one day. */
async function BranchDay({
  slug, userId, instituteId, date, clock, asked, canIn, showStaff, showClasses,
}: Context & { asked: unknown; canIn: (area: StaffArea, branchId: string) => boolean; showStaff: boolean; showClasses: boolean }) {
  const chosen = z.iso.date().safeParse(asked).data;
  const day = chosen && chosen <= date ? chosen : date;
  const { branchList, staff, punches, sessions } = await asUser(userId, async (tx) => {
    const branchList = (
      await tx.select({ id: branches.id, name: branches.name, isActive: branches.isActive }).from(branches)
        .where(eq(branches.instituteId, instituteId)).orderBy(asc(branches.name))
    ).filter((branch) => canIn("salaries", branch.id) || canIn("teaching", branch.id));
    const ids = branchList.map((branch) => branch.id);
    return {
      branchList,
      staff: await tx
        .select({ id: memberDirectory.id, userId: memberDirectory.userId, name: memberDirectory.name, branchId: memberDirectory.branchId })
        .from(memberDirectory)
        .where(
          and(
            eq(memberDirectory.instituteId, instituteId), eq(memberDirectory.status, "active"),
            inArray(memberDirectory.role, ["teacher", "branch_admin", "team"]), inArray(memberDirectory.branchId, ids),
          ),
        )
        .orderBy(asc(memberDirectory.name)),
      punches: await tx
        .select()
        .from(staffPunches)
        .where(and(eq(staffPunches.instituteId, instituteId), inArray(staffPunches.branchId, ids), eq(staffPunches.day, day)))
        .orderBy(asc(staffPunches.punchedAt)),
      sessions: await tx
        .select({
          id: classSessions.id, batchId: classSessions.batchId, batch: batches.name, closedAt: classSessions.closedAt,
          present: sql<number>`count(*) filter (where ${attendance.status} = 'present')::int`,
          total: sql<number>`count(${attendance.id})::int`,
        })
        .from(classSessions)
        .innerJoin(batches, eq(batches.id, classSessions.batchId))
        .leftJoin(attendance, eq(attendance.sessionId, classSessions.id))
        .where(and(eq(classSessions.instituteId, instituteId), inArray(classSessions.branchId, ids), eq(classSessions.heldOn, day)))
        .groupBy(classSessions.id, batches.name)
        .orderBy(asc(batches.name)),
    };
  });
  const ownIds = new Set(staff.filter((person) => person.userId === userId).map((person) => person.id));
  const clear = punches.filter((punch) => punch.status === "waiting" && punch.flags.length === 0 && !ownIds.has(punch.membershipId));
  // People who left still show on the days they worked.
  const people = new Map(staff.map((person) => [person.id, person.name]));
  for (const punch of punches) if (!people.has(punch.membershipId)) people.set(punch.membershipId, punch.name);
  const others = staff.filter((person) => !ownIds.has(person.id));

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{day === date ? "Today" : formatDay(day)}</h2>
        <div className="flex gap-3">
          <ButtonLink href={`?day=${nextDay(day, -1)}`} variant="secondary">Earlier</ButtonLink>
          {day < date && <ButtonLink href={`?day=${nextDay(day, 1)}`} variant="secondary">Later</ButtonLink>}
        </div>
      </div>
      <div className={`grid items-start gap-6 ${showStaff ? "lg:grid-cols-[3fr_2fr]" : ""}`}>
        {showStaff && <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-semibold">Staff times</h3>
            {clear.length > 0 && (
              <form action={decidePunches.bind(null, slug, clear.map((punch) => punch.id), "approved")}>
                <Button>Approve {clear.length} with nothing unusual</Button>
              </form>
            )}
          </div>
          {people.size === 0 && <p className="mt-2 text-stone-700">No staff yet. Invite teachers on the People page.</p>}
          <ul className="divide-y divide-stone-200">
            {[...people].map(([id, name]) => (
              <li key={id} className="py-3">
                <PersonDay slug={slug} name={name} clock={clock} punches={punches.filter((punch) => punch.membershipId === id)} canDecide={!ownIds.has(id)} />
              </li>
            ))}
          </ul>
        </Card>}
        <div className="space-y-6">
          {showClasses && <Card>
            <h3 className="font-semibold">Classes</h3>
            {sessions.length === 0 && <p className="mt-2 text-stone-700">No attendance taken on this day.</p>}
            <ul className="divide-y divide-stone-200">
              {sessions.map((session) => (
                <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <Link href={`/i/${slug}/batches/${session.batchId}/attendance/${session.id}`} className="underline">{session.batch}</Link>
                  <span className="text-sm tabular-nums">{session.present} of {session.total} present</span>
                </li>
              ))}
            </ul>
          </Card>}
          {showStaff && <Card>
            <h3 className="mb-3 font-semibold">Code for the reception</h3>
            <p className="mb-3 text-stone-700">Staff scan it when they start and finish work.</p>
            <div className="flex flex-wrap gap-3">
              {branchList.filter((branch) => branch.isActive && canIn("salaries", branch.id)).map((branch) => (
                <ButtonLink key={branch.id} href={`/i/${slug}/attendance/branch/${branch.id}`} variant="secondary">{branch.name}</ButtonLink>
              ))}
            </div>
          </Card>}
          {showStaff && others.length > 0 && (
            <Card>
              <details className="-my-2.5">
                <summary className="cursor-pointer py-2.5 font-semibold">Add a forgotten time</summary>
                <div className="mt-3">
                  <ActionForm action={addPunch.bind(null, slug)} submit="Add time">
                    <FormSelect label="Person" name="membershipId" defaultValue={others[0].id}>
                      {others.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                    </FormSelect>
                    <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
                      <FormSelect label="Start or finish" name="kind" defaultValue="out">
                        <option value="in">Start</option>
                        <option value="out">Finish</option>
                      </FormSelect>
                      <FormField label="Day" name="day" type="date" required max={date} defaultValue={day} />
                      <FormField label="Time" name="time" type="time" required />
                    </div>
                  </ActionForm>
                </div>
              </details>
            </Card>
          )}
        </div>
      </div>
    </section>
  );
}

function PersonDay({ slug, name, clock, punches, canDecide }: { slug: string; name: string; clock: Intl.DateTimeFormat; punches: Punch[]; canDecide: boolean }) {
  const minutes = workedMinutes(punches.filter((punch) => punch.status === "approved"));
  return (
    <>
      <p className="flex flex-wrap justify-between gap-2">
        <span className="font-medium">{name}</span>
        <span className="text-sm text-stone-600 tabular-nums">
          {punches.length === 0 ? "No times" : minutes > 0 ? `${formatMinutes(minutes)} approved` : ""}
        </span>
      </p>
      <ul className="mt-1 space-y-2">
        {punches.map((punch) => (
          <li key={punch.id}>
            <p className="flex flex-wrap items-center gap-2 tabular-nums">
              {punch.kind === "in" ? "Started" : "Finished"} at {clock.format(punch.punchedAt)}
              {punch.status === "waiting" && <Badge muted>Waiting</Badge>}
              {punch.status === "declined" && <Badge muted>Declined</Badge>}
            </p>
            <Evidence slug={slug} {...punch} />
            {canDecide && (
              <div className="flex gap-6">
                {punch.status !== "approved" && (
                  <form action={decidePunches.bind(null, slug, [punch.id], "approved")}>
                    <RowButton aria-label={`Approve ${punch.kind === "in" ? "start" : "finish"} of ${name}`}>Approve</RowButton>
                  </form>
                )}
                {punch.status !== "declined" && (
                  <form action={decidePunches.bind(null, slug, [punch.id], "declined")}>
                    <RowButton aria-label={`Decline ${punch.kind === "in" ? "start" : "finish"} of ${name}`}>Decline</RowButton>
                  </form>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

const ownMemberships = (tx: Transaction, instituteId: string, userId: string) =>
  tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.instituteId, instituteId), eq(memberships.userId, userId)));

/** For teachers and branch admins: their own times this month. */
async function OwnTimes({ userId, instituteId, date, clock }: Context) {
  const first = `${date.slice(0, 7)}-01`;
  const punches = await asUser(userId, async (tx) =>
    tx
      .select()
      .from(staffPunches)
      .where(
        and(
          inArray(staffPunches.membershipId, ownMemberships(tx, instituteId, userId)),
          gte(staffPunches.day, first), lt(staffPunches.day, addMonths(first, 1)),
        ),
      )
      .orderBy(desc(staffPunches.day), asc(staffPunches.punchedAt)),
  );
  const days = [...new Set(punches.map((punch) => punch.day))];
  const approved = punches.filter((punch) => punch.status === "approved");
  const total = days.reduce((sum, day) => sum + workedMinutes(approved.filter((punch) => punch.day === day)), 0);
  return (
    <section>
      <h2 className="mb-3 text-lg font-bold">My times this month</h2>
      <Card className="max-w-2xl">
        {days.length === 0 ? (
          <p>Scan the code at your branch when you start and finish work. Your times will show here.</p>
        ) : (
          <p className="font-semibold tabular-nums">{formatMinutes(total)} approved</p>
        )}
        <ul className="divide-y divide-stone-200">
          {days.map((day) => (
            <li key={day} className="py-3">
              <p className="font-medium">{formatDay(day)}</p>
              {punches.filter((punch) => punch.day === day).map((punch) => (
                <p key={punch.id} className="flex flex-wrap items-center gap-2 text-stone-700 tabular-nums">
                  {punch.kind === "in" ? "Started" : "Finished"} at {clock.format(punch.punchedAt)}
                  {punch.status !== "approved" && <Badge muted>{punch.status === "waiting" ? "Waiting" : "Declined"}</Badge>}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

type LeaveRow = typeof leaveRequests.$inferSelect;
const leaveDays = ({ fromOn, toOn, halfDay }: LeaveRow) =>
  halfDay ? `half of ${formatDay(fromOn)}` : fromOn === toOn ? formatDay(fromOn) : `${formatDay(fromOn)} to ${formatDay(toOn)}`;

/** For those who approve times: who asked for leave, and who is away. */
async function Leave({ slug, userId, instituteId, date }: Context) {
  // The owner decides about branch admins, and nobody about themselves. The database checks both.
  const list = await asUser(userId, (tx) =>
    tx
      .select()
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.instituteId, instituteId), ne(leaveRequests.userId, userId),
          or(eq(leaveRequests.status, "waiting"), and(inArray(leaveRequests.status, ["paid", "unpaid"]), gte(leaveRequests.toOn, date))),
        ),
      )
      .orderBy(sql`${leaveRequests.status} <> 'waiting'`, asc(leaveRequests.fromOn))
      .limit(100),
  );
  if (list.length === 0) return null;
  return (
    <section>
      <h2 className="mb-3 text-lg font-bold">Leave</h2>
      <Card className="max-w-2xl">
        <ul className="divide-y divide-stone-200">
          {list.map((leave) => (
            <li key={leave.id} className="py-3">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{leave.name}</span> {leaveDays(leave)}
                <Badge tone={leave.status === "waiting" ? "alert" : "normal"}>{leaveLabels[leave.status]}</Badge>
              </p>
              <p className="text-sm break-words text-stone-600">{leave.reason}</p>
              <div className="flex flex-wrap gap-x-6">
                {leave.status !== "paid" && <RowForm action={decideLeave.bind(null, slug, leave.id, "paid")} submit="Approve with pay" label={`Approve the leave of ${leave.name} with pay`} />}
                {leave.status !== "unpaid" && <RowForm action={decideLeave.bind(null, slug, leave.id, "unpaid")} submit="Approve without pay" label={`Approve the leave of ${leave.name} without pay`} />}
                <RowForm action={decideLeave.bind(null, slug, leave.id, "declined")} submit="Decline" label={`Decline the leave of ${leave.name}`} />
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

async function OwnLeave({ slug, userId, instituteId, date }: Context) {
  const list = await asUser(userId, (tx) =>
    tx.select().from(leaveRequests).where(and(eq(leaveRequests.instituteId, instituteId), eq(leaveRequests.userId, userId)))
      .orderBy(desc(leaveRequests.fromOn)).limit(30),
  );
  return (
    <section>
      <h2 className="mb-3 text-lg font-bold">My leave</h2>
      <Card className="max-w-2xl">
        <details className="-my-2.5" open={list.length === 0}>
          <summary className="cursor-pointer py-2.5 font-semibold">Ask for leave</summary>
          <div className="mt-3 mb-4">
            <ActionForm action={askLeave.bind(null, slug)} submit="Ask for leave">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="First day" name="fromOn" type="date" required defaultValue={date} />
                <FormField label="Last day" name="toOn" type="date" hint="Leave empty for one day" />
              </div>
              <FormCheckbox label="Only half a day" name="halfDay" />
              <FormField label="Reason for the leave" name="reason" required maxLength={500} />
            </ActionForm>
          </div>
        </details>
        <ul className="mt-2 divide-y divide-stone-200">
          {list.map((leave) => (
            <li key={leave.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p>{leaveDays(leave)}</p>
                <p className="text-sm break-words text-stone-600">{leave.reason}</p>
              </div>
              <div className="flex items-center gap-4">
                <Badge muted={leave.status === "declined" || leave.status === "withdrawn"} tone={leave.status === "waiting" ? "alert" : undefined}>{leaveLabels[leave.status]}</Badge>
                {leave.status === "waiting" && <RowForm action={decideLeave.bind(null, slug, leave.id, "withdrawn")} submit="Take back" label={`Take back the leave of ${leaveDays(leave)}`} />}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

/** For students: how many classes they came to, and the latest ones. */
async function OwnClasses({ userId, instituteId }: Context) {
  const { totals, latest } = await asUser(userId, async (tx) => {
    const own = and(
      eq(attendance.instituteId, instituteId),
      inArray(attendance.membershipId, ownMemberships(tx, instituteId, userId)),
    );
    return {
      totals: await tx
        .select({
          id: batches.id, batch: batches.name,
          present: sql<number>`count(*) filter (where ${attendance.status} = 'present')::int`,
          total: sql<number>`count(*) filter (where ${attendance.status} <> 'waiting')::int`,
        })
        .from(attendance)
        .innerJoin(batches, eq(batches.id, attendance.batchId))
        .where(own)
        .groupBy(batches.id)
        .orderBy(asc(batches.name)),
      latest: await tx
        .select({ id: attendance.id, status: attendance.status, batch: batches.name, day: classSessions.heldOn })
        .from(attendance)
        .innerJoin(batches, eq(batches.id, attendance.batchId))
        .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
        .where(own)
        .orderBy(desc(classSessions.heldOn))
        .limit(50),
    };
  });
  return (
    <section className="max-w-2xl space-y-6">
      <h2 className="text-lg font-bold">My classes</h2>
      {latest.length === 0 && <Card>Scan the code your teacher shows in class. Your attendance will show here.</Card>}
      {totals.length > 0 && (
        <dl className="grid gap-4 sm:grid-cols-2">
          {totals.map((row) => (
            <Card key={row.id}>
              <dt className="text-sm text-stone-600">{row.batch}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {row.total === 0 ? "Waiting" : `${Math.round((row.present / row.total) * 100)}%`}
              </dd>
              <dd className="text-sm text-stone-600 tabular-nums">{row.present} of {row.total} classes</dd>
            </Card>
          ))}
        </dl>
      )}
      {latest.length > 0 && (
        <Card>
          <ul className="divide-y divide-stone-200">
            {latest.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-3">
                <span>{formatDay(row.day)}, {row.batch}</span>
                <Badge muted={row.status !== "present"}>{{ present: "Present", absent: "Absent", waiting: "Waiting" }[row.status]}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}
