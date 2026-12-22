import type { Metadata } from "next";
import { asc, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { ActionForm, FormField, FormTextArea } from "@/components/action-form";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { courses, courseSubjects, subjects } from "@/db/schema";
import { requireStaff } from "@/lib/access";
import { createCourse } from "./actions";

export const metadata: Metadata = { title: "Courses" };

export default async function CoursesPage({ params }: PageProps<"/i/[slug]/courses">) {
  const { slug } = await params;
  const { user, institute, isOwner } = await requireStaff(slug);
  const { list, links } = await asUser(user.id, async (tx) => ({
    list: await tx
      .select()
      .from(courses)
      .where(eq(courses.instituteId, institute.id))
      .orderBy(desc(courses.isActive), asc(courses.name)),
    links: await tx
      .select({ courseId: courseSubjects.courseId, name: subjects.name, isActive: courseSubjects.isActive })
      .from(courseSubjects)
      .innerJoin(subjects, eq(subjects.id, courseSubjects.subjectId))
      .where(eq(courseSubjects.instituteId, institute.id))
      .orderBy(asc(courseSubjects.position)),
  }));

  return (
    <>
      <PageTitle title="Courses" />
      {list.length === 0 && (
        <Card>
          <p>
            {isOwner
              ? "Add your first course below. A course can hold several subjects, and all branches share it."
              : "The institute owner has not added a course yet."}
          </p>
        </Card>
      )}
      <ul className="grid gap-4 sm:grid-cols-2">
        {list.map((course) => {
          const names = links.filter((link) => link.courseId === course.id && link.isActive).map((link) => link.name);
          return (
            <li key={course.id}>
              <Card className="h-full">
                <h2 className="text-lg font-bold">
                  <Link href={`/i/${slug}/courses/${course.id}`} className="underline">
                    {course.name}
                  </Link>{" "}
                  {!course.isActive && <Badge muted>Closed</Badge>}
                </h2>
                <p className="mt-1 text-sm text-stone-600">
                  {names.length ? new Intl.ListFormat("en").format(names) : "No subjects yet"}
                </p>
              </Card>
            </li>
          );
        })}
      </ul>
      {isOwner && (
        <Card className="mt-6">
          <h2 className="mb-4 text-lg font-bold">Add a course</h2>
          <ActionForm action={createCourse.bind(null, slug)} submit="Add course">
            <FormField label="Course name" name="name" required maxLength={120} hint="For example Full Stack Python" />
            <FormTextArea label="Description" name="description" maxLength={2000} />
          </ActionForm>
        </Card>
      )}
    </>
  );
}
