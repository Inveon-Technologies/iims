import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { LiveClassFields } from "@/components/live-class-fields";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { today } from "@/lib/teaching";
import { planClass } from "../../../../live/actions";

export const metadata: Metadata = { title: "Plan a class" };

export default async function NewLiveClassPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/live/new">) {
  const { slug, batchId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  requireId(batchId);
  const [batch] = await asUser(user.id, (tx) =>
    tx.select().from(batches).where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id))),
  );
  if (!batch || !(canManageBranch(batch.branchId) || teacherBranchIds.includes(batch.branchId))) notFound();
  return (
    <>
      <PageTitle title={`Plan a class for ${batch.name}`} />
      <Card>
        <ActionForm action={planClass.bind(null, slug, batchId)} submit="Plan class">
          <LiveClassFields
            isNew
            values={{ day: today(institute.timezone).date, startTime: batch.startsAt.slice(0, 5), endTime: batch.endsAt.slice(0, 5), isOnline: true }}
          />
        </ActionForm>
      </Card>
    </>
  );
}
