import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { ActionForm, FormSelect } from "@/components/action-form";
import { BatchFields } from "@/components/batch-fields";
import { Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, courses } from "@/db/schema";
import { requireStaff } from "@/lib/access";
import { today } from "@/lib/teaching";
import { createBatch } from "../actions";

export const metadata: Metadata = { title: "Add a batch" };

export default async function NewBatchPage({ params }: PageProps<"/i/[slug]/batches/new">) {
  const { slug } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  const { branchList, courseList } = await asUser(user.id, async (tx) => ({
    branchList: await tx
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(and(eq(branches.instituteId, institute.id), eq(branches.isActive, true)))
      .orderBy(asc(branches.name)),
    courseList: await tx
      .select({ id: courses.id, name: courses.name })
      .from(courses)
      .where(and(eq(courses.instituteId, institute.id), eq(courses.isActive, true)))
      .orderBy(asc(courses.name)),
  }));
  const allowed = branchList.filter((branch) => canManageBranch(branch.id) || teacherBranchIds.includes(branch.id));

  return (
    <>
      <PageTitle title="Add a batch" />
      <Card>
        {allowed.length === 0 || courseList.length === 0 ? (
          <Notice tone="info">
            A batch needs an open branch and a course. The institute owner can add both.
          </Notice>
        ) : (
          <ActionForm action={createBatch.bind(null, slug)} submit="Add batch">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormSelect label="Course" name="courseId" required defaultValue={courseList[0].id}>
                {courseList.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.name}
                  </option>
                ))}
              </FormSelect>
              <FormSelect label="Branch" name="branchId" required defaultValue={allowed[0].id}>
                {allowed.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </FormSelect>
            </div>
            <BatchFields batch={{ weekdays: institute.workingDays, startsOn: today(institute.timezone).date }} />
          </ActionForm>
        )}
      </Card>
    </>
  );
}
