import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { BatchFields } from "@/components/batch-fields";
import { Button, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { setBatchActive, updateBatch } from "../../actions";

export const metadata: Metadata = { title: "Edit batch" };

export default async function EditBatchPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/edit">) {
  const { slug, batchId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  requireId(batchId);
  const [batch] = await asUser(user.id, (tx) =>
    tx
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id))),
  );
  if (!batch || !(canManageBranch(batch.branchId) || teacherBranchIds.includes(batch.branchId))) notFound();

  return (
    <>
      <PageTitle title={`Edit ${batch.name}`} />
      <Card>
        <ActionForm action={updateBatch.bind(null, slug, batch.id)} submit="Save batch">
          <BatchFields batch={batch} />
        </ActionForm>
      </Card>
      <Card className="mt-6">
        <h2 className="text-lg font-bold">{batch.isActive ? "Close this batch" : "Reopen this batch"}</h2>
        <p className="mt-1 mb-4 text-sm text-stone-600">
          {batch.isActive
            ? "Use this when the course is finished. Students can still see the syllabus and notes."
            : "It will show in the daily class list again."}
        </p>
        <form action={setBatchActive.bind(null, slug, batch.id, !batch.isActive)}>
          <Button variant="secondary">{batch.isActive ? "Close batch" : "Reopen batch"}</Button>
        </form>
      </Card>
    </>
  );
}
