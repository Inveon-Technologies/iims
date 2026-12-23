import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { BatchCard } from "@/components/batch-card";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, memberDirectory } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { loadBatches } from "@/lib/batch-list";

export const metadata: Metadata = { title: "Batches" };

export default async function BatchesPage({ params }: PageProps<"/i/[slug]/batches">) {
  const { slug } = await params;
  const { user, institute, isStaff, can, roles, canTeachIn } = await requireInstitute(slug);
  const { list, roster, teachers } = await asUser(user.id, async (tx) => ({
    ...(await loadBatches(tx, institute.id)),
    teachers: can("teaching")
      ? await tx
          .select({ id: memberDirectory.id, name: memberDirectory.name, branchId: branches.id, branch: branches.name })
          .from(memberDirectory)
          .innerJoin(branches, eq(branches.id, memberDirectory.branchId))
          .where(
            and(
              eq(memberDirectory.instituteId, institute.id),
              eq(memberDirectory.role, "teacher"),
              eq(memberDirectory.status, "active"),
            ),
          )
          .orderBy(asc(memberDirectory.name))
      : [],
  }));

  const open = new Set(list.filter(({ batch }) => batch.isActive).map(({ batch }) => batch.id));
  const workload = teachers
    .filter((teacher) => canTeachIn(teacher.branchId))
    .map((teacher) => {
      const own = new Set(roster.filter((row) => row.membershipId === teacher.id && open.has(row.batchId)).map((row) => row.batchId));
      const students = new Set(
        roster.filter((row) => row.role === "student" && own.has(row.batchId)).map((row) => row.membershipId),
      );
      return { ...teacher, batches: own.size, students: students.size };
    });

  return (
    <>
      <PageTitle title="Batches">
        {(can("teaching") || roles.includes("teacher")) && <ButtonLink href={`/i/${slug}/batches/new`}>Add a batch</ButtonLink>}
      </PageTitle>
      {list.length === 0 && (
        <Card>
          <p>{isStaff ? "No batches yet." : "You are not in a batch yet. Your institute will add you to one."}</p>
        </Card>
      )}
      <ul className="grid gap-4 sm:grid-cols-2">
        {list.map(({ batch, students, branch, ...rest }) => (
          <li key={batch.id}>
            <BatchCard
              slug={slug}
              batch={batch}
              branch={can("teaching") ? branch : undefined}
              students={isStaff ? students : undefined}
              {...rest}
            />
          </li>
        ))}
      </ul>
      {workload.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-2 text-lg font-bold">Teacher workload</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-sm text-stone-600">
                <tr>
                  <th className="py-2 pr-4 font-medium">Teacher</th>
                  <th className="py-2 pr-4 font-medium">Branch</th>
                  <th className="py-2 pr-4 text-right font-medium">Batches</th>
                  <th className="py-2 text-right font-medium">Students</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 border-t border-stone-200">
                {workload.map((teacher) => (
                  <tr key={teacher.id}>
                    <th scope="row" className="py-2 pr-4 font-normal">{teacher.name}</th>
                    <td className="py-2 pr-4">{teacher.branch}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{teacher.batches}</td>
                    <td className="py-2 text-right tabular-nums">{teacher.students}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
