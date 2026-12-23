import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AssignmentFields } from "@/components/assignment-fields";
import { Button, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { assignmentGuides, assignments, batches } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { splitMoment } from "@/lib/assignments";
import { loadSyllabus } from "@/lib/teaching";
import { hasAssistant } from "@/lib/assistant";
import { setAssignmentActive, updateAssignment } from "../../actions";

export const metadata: Metadata = { title: "Edit assignment" };

export default async function EditAssignmentPage({ params }: PageProps<"/i/[slug]/assignments/[assignmentId]/edit">) {
  const { slug, assignmentId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds } = await requireStaff(slug);
  requireId(assignmentId);
  const found = await asUser(user.id, async (tx) => {
    const [row] = await tx
      .select({ assignment: assignments, guide: assignmentGuides.guide, courseId: batches.courseId })
      .from(assignments)
      .innerJoin(batches, eq(batches.id, assignments.batchId))
      .leftJoin(assignmentGuides, eq(assignmentGuides.assignmentId, assignments.id))
      .where(and(eq(assignments.id, assignmentId), eq(assignments.instituteId, institute.id)));
    return row && { ...row, assistant: await hasAssistant(tx, institute.id), syllabus: await loadSyllabus(tx, row.courseId) };
  });
  if (!found) notFound();
  const { assignment, guide, syllabus } = found;
  if (!(canTeachIn(assignment.branchId) || teacherBranchIds.includes(assignment.branchId))) notFound();
  const due = splitMoment(assignment.dueAt, institute.timezone);

  return (
    <>
      <PageTitle title={`Edit ${assignment.name}`} />
      <Card>
        <ActionForm action={updateAssignment.bind(null, slug, assignment.id)} submit="Save assignment">
          <AssignmentFields
            hasAssistant={found.assistant}
            values={{ ...assignment, guide, dueDay: due.day, dueTime: due.time }}
            topics={syllabus.flatMap((subject) => subject.chapters.flatMap((chapter) => chapter.topics))}
          />
        </ActionForm>
      </Card>
      <Card className="mt-6">
        <h2 className="text-lg font-bold">{assignment.isActive ? "Remove this assignment" : "Bring this assignment back"}</h2>
        <p className="mt-1 mb-4 text-sm text-stone-600">
          {assignment.isActive
            ? "Students no longer see it. Work and marks are kept, and you can bring it back."
            : "Students see it again, with their work and marks."}
        </p>
        <form action={setAssignmentActive.bind(null, slug, assignment.id, !assignment.isActive)}>
          <Button variant="secondary">{assignment.isActive ? "Remove assignment" : "Bring back"}</Button>
        </form>
      </Card>
    </>
  );
}
