import type { Metadata } from "next";
import { and, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { WorkBadge } from "@/components/work-badge";
import { PAGE_SIZE, Pages, readPage, Tabs } from "@/components/list-tools";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { assignments, batches, memberships, submissions } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { formatMoment, isToDo } from "@/lib/assignments";

export const metadata: Metadata = { title: "Assignments" };

export default async function AssignmentsPage({ params, searchParams }: PageProps<"/i/[slug]/assignments">) {
  const { slug } = await params;
  const { user, institute, isStaff, canManageBranch, teacherBranchIds } = await requireInstitute(slug);
  const query = await searchParams;
  const page = readPage(query.page);
  const onlyToDo = query.show === "todo";
  const count = (status: "handed_in" | "returned") =>
    sql<number>`(select count(*)::int from submissions s where s.assignment_id = ${assignments.id} and s.status = ${status})`;

  const rows = await asUser(user.id, (tx) =>
    tx
      .select({
        assignment: assignments,
        batch: batches.name,
        waiting: count("handed_in"),
        returned: count("returned"),
        work: submissions,
      })
      .from(assignments)
      .innerJoin(batches, eq(batches.id, assignments.batchId))
      .leftJoin(
        submissions,
        and(
          eq(submissions.assignmentId, assignments.id),
          sql`${submissions.membershipId} in (select ${memberships.id} from ${memberships} where ${memberships.userId} = ${user.id})`,
        ),
      )
      .where(and(eq(assignments.instituteId, institute.id), eq(assignments.isActive, true), onlyToDo ? isToDo(user.id) : undefined))
      .orderBy(desc(assignments.dueAt), assignments.id)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  );
  const base = `/i/${slug}/assignments`;

  return (
    <>
      <PageTitle title="Assignments" />
      <Tabs
        label="Which assignments"
        items={[
          { href: base, label: "All", current: !onlyToDo },
          { href: `${base}?show=todo`, label: isStaff ? "To mark" : "To do", current: onlyToDo },
        ]}
      />
      <Card>
        {rows.length === 0 && (
          <p>
            {onlyToDo
              ? isStaff ? "No work is waiting for marks." : "You have nothing to hand in."
              : isStaff ? "No assignments yet. Open a batch to give one." : "You have no assignments yet."}
          </p>
        )}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map(({ assignment, batch, waiting, returned, work }) => (
            <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
              <div className="min-w-0">
                <Link href={`${base}/${assignment.id}`} className="font-medium break-words text-teal-800 underline">{assignment.name}</Link>
                <p className="text-sm text-stone-600">{batch}. Hand in by {formatMoment(assignment.dueAt, institute.timezone)}</p>
              </div>
              {canManageBranch(assignment.branchId) || teacherBranchIds.includes(assignment.branchId) ? (
                <p className="flex items-center gap-2 text-sm tabular-nums">
                  {waiting > 0 && <Badge tone="alert">{waiting} to mark</Badge>}
                  {returned} marked
                </p>
              ) : (
                <WorkBadge work={work} assignment={assignment} />
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={onlyToDo ? { show: "todo" } : {}} />
    </>
  );
}
