import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormCheckbox, FormField, FormTextArea } from "@/components/action-form";
import { Badge, Button, Card, PageTitle, RowButton, SelectField } from "@/components/ui";
import { asUser } from "@/db";
import { courses, subjects } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { loadSyllabus } from "@/lib/teaching";
import { addSubject, copyCourse, createSubject, removeSubject, setCourseActive, updateCourse } from "../actions";

export const metadata: Metadata = { title: "Course" };

export default async function CoursePage({ params }: PageProps<"/i/[slug]/courses/[courseId]">) {
  const { slug, courseId } = await params;
  const { user, institute, isOwner } = await requireStaff(slug);
  requireId(courseId);
  const { course, syllabus, allSubjects } = await asUser(user.id, async (tx) => ({
    course: (
      await tx
        .select()
        .from(courses)
        .where(and(eq(courses.id, courseId), eq(courses.instituteId, institute.id)))
    )[0],
    syllabus: await loadSyllabus(tx, courseId),
    allSubjects: await tx
      .select({ id: subjects.id, name: subjects.name })
      .from(subjects)
      .where(eq(subjects.instituteId, institute.id))
      .orderBy(asc(subjects.name)),
  }));
  if (!course) notFound();
  const others = allSubjects.filter((subject) => !syllabus.some((entry) => entry.id === subject.id));

  return (
    <>
      <PageTitle title={course.name}>{!course.isActive && <Badge muted>Closed</Badge>}</PageTitle>
      {!isOwner && course.description && <p className="mb-6 whitespace-pre-line">{course.description}</p>}
      <Card>
        <h2 className="mb-2 text-lg font-bold">Subjects</h2>
        {syllabus.length === 0 && <p className="text-stone-600">No subjects yet.</p>}
        <ul className="divide-y divide-stone-200">
          {syllabus.map((subject) => {
            const topicCount = subject.chapters.reduce((sum, chapter) => sum + chapter.topics.length, 0);
            return (
              <li key={subject.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                <div>
                  <Link href={`/i/${slug}/courses/subjects/${subject.id}`} className="font-medium underline">
                    {subject.name}
                  </Link>
                  <p className="text-sm text-stone-600">
                    Chapters: {subject.chapters.length}. Topics: {topicCount}.
                  </p>
                </div>
                {isOwner && (
                  <form action={removeSubject.bind(null, slug, subject.linkId)}>
                    <RowButton aria-label={`Remove ${subject.name} from this course`}>Remove</RowButton>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {isOwner && (
        <>
          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <Card>
              <h2 className="mb-4 text-lg font-bold">Add a new subject</h2>
              <ActionForm action={createSubject.bind(null, slug, course.id)} submit="Add subject">
                <FormField label="Subject name" name="name" required maxLength={120} />
              </ActionForm>
            </Card>
            {others.length > 0 && (
              <Card>
                <h2 className="mb-4 text-lg font-bold">Use an existing subject</h2>
                <form action={addSubject.bind(null, slug, course.id)} className="space-y-4">
                  <SelectField
                    label="Subject"
                    name="subjectId"
                    required
                    hint="Its syllabus is shared with every course that uses it."
                  >
                    {others.map((subject) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.name}
                      </option>
                    ))}
                  </SelectField>
                  <Button variant="secondary">Add to course</Button>
                </form>
              </Card>
            )}
          </div>
          <Card className="mt-6">
            <details className="-my-2.5">
              <summary className="cursor-pointer py-2.5 font-semibold">Course details</summary>
              <div className="mt-4">
                <ActionForm action={updateCourse.bind(null, slug, course.id)} submit="Save course">
                  <FormField label="Course name" name="name" required maxLength={120} defaultValue={course.name} />
                  <FormTextArea
                    label="Description"
                    name="description"
                    maxLength={2000}
                    defaultValue={course.description ?? ""}
                  />
                </ActionForm>
                <form action={setCourseActive.bind(null, slug, course.id, !course.isActive)} className="mt-6">
                  <Button variant="secondary">{course.isActive ? "Close course" : "Reopen course"}</Button>
                  <p className="mt-2 text-sm text-stone-600">
                    No new batch can use a closed course. Its current batches carry on.
                  </p>
                </form>
              </div>
            </details>
          </Card>
          <Card className="mt-6">
            <details className="-my-2.5">
              <summary className="cursor-pointer py-2.5 font-semibold">Copy this course</summary>
              <div className="mt-4">
                <ActionForm action={copyCourse.bind(null, slug, course.id)} submit="Copy course">
                  <FormField label="Name of the new course" name="name" required maxLength={120} />
                  <FormCheckbox label="Give the copy its own subjects, so that changes to them do not reach this course" name="separate" />
                </ActionForm>
              </div>
            </details>
          </Card>
        </>
      )}
    </>
  );
}
