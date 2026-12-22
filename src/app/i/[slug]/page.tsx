import { and, count, eq, lte, sql } from "drizzle-orm";
import { BatchCard } from "@/components/batch-card";
import { BranchFigures } from "@/components/branch-figures";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { LiveClassList } from "@/components/live-class-list";
import { asUser } from "@/db";
import { assignments, branches, enquiries, liveClasses, memberships, quizzes } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { isToDo } from "@/lib/assignments";
import { loadBatches } from "@/lib/batch-list";
import { loadBranchFigures } from "@/lib/dashboard";
import { loadDue } from "@/lib/fees";
import { loadLiveClasses } from "@/lib/live-classes";
import { formatMoney } from "@/lib/money";
import { isToMark, isToTake } from "@/lib/quizzes";
import { roleLabels } from "@/lib/roles";
import { hasClassOn, today } from "@/lib/teaching";

export default async function OverviewPage({ params }: PageProps<"/i/[slug]">) {
  const { slug } = await params;
  const { user, institute, roles, isOwner, isStaff, canManagePeople } = await requireInstitute(slug);

  const now = today(institute.timezone);
  const { people, toDo, lessons, quizCount, branchCount, callCount, fees, list, roster, figuresByBranch } = await asUser(user.id, async (tx) => ({
    people: await tx
      .select({ role: memberships.role, total: count() })
      .from(memberships)
      .where(and(eq(memberships.instituteId, institute.id), eq(memberships.status, "active")))
      .groupBy(memberships.role),
    toDo: await tx.$count(
      assignments,
      and(eq(assignments.instituteId, institute.id), eq(assignments.isActive, true), isToDo(user.id)),
    ),
    // What is on now, or starts within a day.
    lessons: await loadLiveClasses(
      tx, and(eq(liveClasses.instituteId, institute.id), sql`${liveClasses.startsAt} < now() + interval '1 day'`), true, 3,
    ),
    quizCount: await tx.$count(
      quizzes,
      and(eq(quizzes.instituteId, institute.id), eq(quizzes.isActive, true), isStaff ? isToMark : isToTake(user.id)),
    ),
    branchCount: await tx.$count(branches, and(eq(branches.instituteId, institute.id), eq(branches.isActive, true))),
    callCount: canManagePeople
      ? await tx.$count(
          enquiries,
          and(eq(enquiries.instituteId, institute.id), eq(enquiries.status, "open"), lte(enquiries.nextCallOn, now.date)),
        )
      : 0,
    // Staff see what their branches are owed, and a student sees their own.
    fees: await loadDue(tx, institute.id, now.date),
    figuresByBranch: canManagePeople ? await loadBranchFigures(tx, institute.id, now.date) : [],
    ...(await loadBatches(tx, institute.id)),
  }));
  const total = (role: string) => people.find((row) => row.role === role)?.total ?? 0;

  const open = list.filter(({ batch }) => batch.isActive);
  const classesToday = open.filter(({ batch }) => hasClassOn(batch, now));
  // A teacher's own students, each counted once even when they are in two batches.
  const openIds = new Set(open.map(({ batch }) => batch.id));
  const students = new Set(
    roster.filter((row) => row.role === "student" && openIds.has(row.batchId)).map((row) => row.membershipId),
  );
  const figures: [string, number][] = canManagePeople
    ? [
        ["Branches", branchCount],
        ["Branch admins", total("branch_admin")],
        ["Teachers", total("teacher")],
        ["Students", figuresByBranch.reduce((sum, row) => sum + row.students, 0)],
      ]
    : isStaff
      ? [
          ["My batches", open.length],
          ["My students", students.size],
        ]
      : [];

  return (
    <>
      <PageTitle title="Overview">
        <span className="flex gap-1">
          {[...new Set(roles)].map((role) => (
            <Badge key={role}>{roleLabels[role]}</Badge>
          ))}
        </span>
      </PageTitle>
      {figures.length > 0 && (
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {figures.map(([label, value]) => (
            <div key={label} className="rounded-lg border border-stone-200 bg-white p-4">
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="mt-1 text-3xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {callCount > 0 && (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <p>
            {callCount === 1 ? "1 enquiry is" : `${callCount} enquiries are`} waiting for a call today.
          </p>
          <ButtonLink href={`/i/${slug}/enquiries`} variant="secondary">
            See who to call
          </ButtonLink>
        </Card>
      )}
      {lessons.length > 0 && (
        <Card className="mt-6">
          <h2 className="font-semibold">Next classes</h2>
          <LiveClassList slug={slug} rows={lessons} timezone={institute.timezone} showBatch />
        </Card>
      )}
      {toDo > 0 && (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <p>
            {isStaff
              ? `${toDo === 1 ? "1 assignment has" : `${toDo} assignments have`} work waiting for marks.`
              : `You have ${toDo === 1 ? "1 assignment" : `${toDo} assignments`} to hand in.`}
          </p>
          <ButtonLink href={`/i/${slug}/assignments?show=todo`} variant="secondary">
            {isStaff ? "Mark the work" : "See what to do"}
          </ButtonLink>
        </Card>
      )}
      {quizCount > 0 && (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <p>
            {isStaff
              ? `${quizCount === 1 ? "1 quiz has" : `${quizCount} quizzes have`} written answers waiting for marks.`
              : `${quizCount === 1 ? "1 quiz is" : `${quizCount} quizzes are`} open for you now.`}
          </p>
          <ButtonLink href={`/i/${slug}/quizzes?show=todo`} variant="secondary">{isStaff ? "Mark the answers" : "Open quizzes"}</ButtonLink>
        </Card>
      )}
      {fees.due > 0 && (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <p>
            {canManagePeople
              ? `${fees.students === 1 ? "1 student has" : `${fees.students} students have`} ${formatMoney(fees.due)} of fees due.`
              : `You have ${formatMoney(fees.due)} of fees to pay.`}
          </p>
          <ButtonLink href={`/i/${slug}/fees`} variant="secondary">
            {canManagePeople ? "See who has to pay" : "See my fees"}
          </ButtonLink>
        </Card>
      )}
      {figuresByBranch.length > 0 && <BranchFigures rows={figuresByBranch} batches={open} date={now.date} />}
      {!canManagePeople && open.length === 0 && (
        <Card className="mt-6">
          <p>You have joined {institute.name}. Your classes will appear here once you are added to a batch.</p>
        </Card>
      )}
      {(canManagePeople ? classesToday : open).length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">{canManagePeople ? "Classes today" : "My batches"}</h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {(canManagePeople ? classesToday : open).map(({ batch, branch, students: size, ...rest }) => (
              <li key={batch.id}>
                <BatchCard
                  slug={slug}
                  batch={batch}
                  branch={canManagePeople ? branch : undefined}
                  students={isStaff ? size : undefined}
                  {...rest}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {isOwner && branchCount === 0 && (
        <Card className="mt-6">
          <p className="mb-4">Add your first branch. After that you can invite its admin, teachers and students.</p>
          <ButtonLink href={`/i/${slug}/branches/new`}>Add a branch</ButtonLink>
        </Card>
      )}
    </>
  );
}
