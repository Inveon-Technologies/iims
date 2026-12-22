import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ProgressReport } from "@/components/progress-report";
import { ButtonLink, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batchRoster } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { loadStudentProgress } from "@/lib/progress";

export const metadata: Metadata = { title: "Progress of a student" };

export default async function StudentProgressPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/students/[membershipId]">) {
  const { slug, batchId, membershipId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  requireId(batchId);
  requireId(membershipId);
  const data = await asUser(user.id, async (tx) => {
    const [student] = await tx
      .select()
      .from(batchRoster)
      .where(
        and(
          eq(batchRoster.instituteId, institute.id), eq(batchRoster.batchId, batchId),
          eq(batchRoster.membershipId, membershipId), eq(batchRoster.role, "student"),
        ),
      );
    if (!student || !(canManageBranch(student.branchId) || teacherBranchIds.includes(student.branchId))) return null;
    return { student, progress: await loadStudentProgress(tx, institute.id, [membershipId], institute.timezone, batchId) };
  });
  if (!data) notFound();
  return (
    <>
      <PageTitle title={data.student.name}>
        <ButtonLink href={`/i/${slug}/batches/${batchId}`} variant="secondary">Back to the batch</ButtonLink>
      </PageTitle>
      <p className="mb-6 text-stone-700">This is their progress in this batch, as the student sees it. Marks that are not released are left out.</p>
      <ProgressReport slug={slug} progress={data.progress} timezone={institute.timezone} />
    </>
  );
}
