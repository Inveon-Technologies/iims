import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AssignmentFields } from "@/components/assignment-fields";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { splitMoment } from "@/lib/assignments";
import { hasAssistant } from "@/lib/assistant";
import { loadSyllabus } from "@/lib/teaching";
import { createAssignment } from "../../../../assignments/actions";

export const metadata: Metadata = { title: "Give an assignment" };

const WEEK_MS = 7 * 24 * 60 * 60_000;
const nextWeek = (timezone: string) => splitMoment(new Date(Date.now() + WEEK_MS), timezone).day;

export default async function NewAssignmentPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/assignments/new">) {
  const { slug, batchId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds } = await requireStaff(slug);
  requireId(batchId);
  const found = await asUser(user.id, async (tx) => {
    const [batch] = await tx.select().from(batches).where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
    return batch && { batch, assistant: await hasAssistant(tx, institute.id), syllabus: await loadSyllabus(tx, batch.courseId) };
  });
  if (!found || !(canTeachIn(found.batch.branchId) || teacherBranchIds.includes(found.batch.branchId))) notFound();

  return (
    <>
      <PageTitle title={`Give an assignment to ${found.batch.name}`} />
      <Card>
        <ActionForm action={createAssignment.bind(null, slug, batchId)} submit="Give assignment">
          <AssignmentFields
            hasAssistant={found.assistant}
            values={{ maxMarks: 20, dueDay: nextWeek(institute.timezone), dueTime: "20:00", allowLate: true }}
            topics={found.syllabus.flatMap((subject) => subject.chapters.flatMap((chapter) => chapter.topics))}
          />
        </ActionForm>
      </Card>
    </>
  );
}
