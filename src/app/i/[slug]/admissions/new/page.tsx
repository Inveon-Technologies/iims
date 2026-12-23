import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { StudentFields } from "@/components/student-fields";
import { Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches, courses, enquiries } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { today } from "@/lib/teaching";
import { admitStudent } from "../actions";

export const metadata: Metadata = { title: "Admit a student" };

export default async function NewAdmissionPage({ params, searchParams }: PageProps<"/i/[slug]/admissions/new">) {
  const { slug } = await params;
  const access = await requireArea(slug, "admissions");
  const { user, institute } = access;
  const { enquiry: enquiryId } = await searchParams;
  const { enquiry, branchList, courseList, batchList } = await asUser(user.id, async (tx) => ({
    enquiry: enquiryId
      ? (
          await tx
            .select()
            .from(enquiries)
            .where(and(eq(enquiries.id, requireId(String(enquiryId))), eq(enquiries.instituteId, institute.id)))
        )[0]
      : undefined,
    ...(await loadChoices(tx, access)),
    batchList: await tx
      .select({ id: batches.id, name: batches.name, branchId: batches.branchId, courseId: batches.courseId, course: courses.name })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.instituteId, institute.id), eq(batches.isActive, true)))
      .orderBy(asc(courses.name), asc(batches.name)),
  }));
  if (enquiryId && !enquiry) notFound();
  if (enquiry && enquiry.status !== "open") redirect(`/i/${slug}/enquiries/${enquiry.id}`);

  // An enquiry stays with its branch.
  const choices = enquiry ? branchList.filter((branch) => branch.id === enquiry.branchId) : branchList;
  const branchIds = new Set(choices.map((branch) => branch.id));
  const branchName = new Map(choices.map((branch) => [branch.id, branch.name]));
  const usable = batchList.filter((batch) => branchIds.has(batch.branchId));
  const startCourse = courseList.find((course) => course.id === enquiry?.courseId) ?? courseList[0];

  return (
    <>
      <PageTitle title={enquiry ? `Admit ${enquiry.name}` : "Admit a student"} />
      <Card>
        {choices.length === 0 || courseList.length === 0 ? (
          <Notice tone="info">An admission needs an open branch and a course. The institute owner can add both.</Notice>
        ) : (
          <ActionForm action={admitStudent.bind(null, slug, enquiry?.id ?? null)} submit="Admit student">
            <StudentFields student={enquiry} />
            <div className="grid gap-4 border-t border-stone-200 pt-4 sm:grid-cols-2">
              <FormSelect label="Course" name="courseId" required defaultValue={startCourse.id}>
                {courseList.map((course) => (
                  <option key={course.id} value={course.id}>{course.name}</option>
                ))}
              </FormSelect>
              <FormSelect
                label="Batch"
                name="batchId"
                defaultValue=""
                hint="The student is added to it when they join. You can choose one later."
              >
                <option value="">Decide later</option>
                {usable.map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {batch.course}: {batch.name}
                    {choices.length > 1 && ` (${branchName.get(batch.branchId)})`}
                  </option>
                ))}
              </FormSelect>
              <FormSelect label="Branch" name="branchId" required defaultValue={choices[0].id}>
                {choices.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </FormSelect>
              <FormField
                label="Admission date"
                name="admittedOn"
                type="date"
                required
                defaultValue={today(institute.timezone).date}
              />
            </div>
          </ActionForm>
        )}
      </Card>
    </>
  );
}
