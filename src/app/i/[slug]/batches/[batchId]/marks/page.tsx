import type { Metadata } from "next";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { assignments, batches, batchRoster, submissions } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { loadBatchMarks } from "@/lib/quizzes";

export const metadata: Metadata = { title: "Mark sheet" };

type Column = { id: string; href: string; name: string; when: Date; highest: number; marks: Map<string, number | null> };

export default async function MarkSheetPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/marks">) {
  const { slug, batchId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  requireId(batchId);
  const data = await asUser(user.id, async (tx) => {
    const [batch] = await tx.select().from(batches).where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
    return batch && {
      batch,
      students: await tx
        .select({ id: batchRoster.membershipId, name: batchRoster.name })
        .from(batchRoster)
        .where(and(eq(batchRoster.batchId, batchId), eq(batchRoster.role, "student")))
        .orderBy(asc(batchRoster.name)),
      work: await tx
        .select({ assignment: assignments, student: submissions.membershipId, marks: submissions.marks })
        .from(assignments)
        .innerJoin(submissions, and(eq(submissions.assignmentId, assignments.id), isNotNull(submissions.marks)))
        .where(and(eq(assignments.batchId, batchId), eq(assignments.isActive, true))),
      quizMarks: await loadBatchMarks(tx, batchId),
    };
  });
  if (!data || !(canManageBranch(data.batch.branchId) || teacherBranchIds.includes(data.batch.branchId))) notFound();

  const columns = new Map<string, Column>();
  const add = (column: Omit<Column, "marks">, student: string, marks: number | null) => {
    if (!columns.has(column.id)) columns.set(column.id, { ...column, marks: new Map() });
    columns.get(column.id)!.marks.set(student, marks);
  };
  for (const { assignment, student, marks } of data.work) {
    const { id, name, dueAt, maxMarks } = assignment;
    add({ id, name, when: dueAt, highest: maxMarks, href: `/i/${slug}/assignments/${id}` }, student, marks);
  }
  for (const { id, name, opensAt, highest, student, marks } of data.quizMarks) {
    add({ id, name, when: opensAt, highest, href: `/i/${slug}/quizzes/${id}` }, student, marks);
  }
  const ordered = [...columns.values()].sort((a, b) => a.when.getTime() - b.when.getTime());
  const total = (student: string) => {
    const counted = ordered.filter((column) => column.marks.has(student));
    const highest = counted.reduce((sum, column) => sum + column.highest, 0);
    return highest ? `${Math.round((counted.reduce((sum, column) => sum + (column.marks.get(student) ?? 0), 0) / highest) * 100)}%` : "";
  };
  const cell = "border-b border-stone-200 px-3 py-2";
  return (
    <>
      <PageTitle title={`Marks of ${data.batch.name}`}>
        <ButtonLink href={`/i/${slug}/batches/${batchId}`} variant="secondary">Back to the batch</ButtonLink>
      </PageTitle>
      <Card>
        {ordered.length === 0 ? (
          <p>Marks of assignments, quizzes and exams show here once there are some.</p>
        ) : (
          <>
            <p className="mb-4 text-sm text-stone-600">The total counts only what a student has marks for. Absent counts as 0. Students may not have seen all of these marks yet.</p>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Marks">
              <table className="text-sm tabular-nums">
                <thead>
                  <tr className="text-left align-bottom">
                    <th scope="col" className={cell}>Student</th>
                    <th scope="col" className={`${cell} text-right`}>Total</th>
                    {ordered.map((column) => (
                      <th key={column.id} scope="col" className={`${cell} min-w-28 text-right font-medium`}>
                        <Link href={column.href} className="text-teal-800 underline">{column.name}</Link>
                        <span className="block font-normal text-stone-600">of {column.highest}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((student) => (
                    <tr key={student.id}>
                      <th scope="row" className={`${cell} min-w-32 text-left font-medium`}>{student.name}</th>
                      <td className={`${cell} text-right font-semibold`}>{total(student.id)}</td>
                      {ordered.map((column) => (
                        <td key={column.id} className={`${cell} text-right`}>
                          {column.marks.has(student.id) ? (column.marks.get(student.id) ?? "Absent") : ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
