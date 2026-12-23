import type { Metadata } from "next";
import { asc, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, courses, enquiries, enquiryForms } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { createFormLink } from "../actions";

export const metadata: Metadata = { title: "Enquiry forms" };

export default async function FormsPage({ params }: PageProps<"/i/[slug]/enquiries/forms">) {
  const { slug } = await params;
  const access = await requireArea(slug, "enquiries");
  const { list, branchList, courseList } = await asUser(access.user.id, async (tx) => ({
    list: await tx
      .select({
        form: enquiryForms,
        branch: branches.name,
        course: courses.name,
        total: sql<number>`(select count(*)::int from ${enquiries} where ${enquiries.formId} = ${enquiryForms.id})`,
      })
      .from(enquiryForms)
      .innerJoin(branches, eq(branches.id, enquiryForms.branchId))
      .leftJoin(courses, eq(courses.id, enquiryForms.courseId))
      .where(eq(enquiryForms.instituteId, access.institute.id))
      .orderBy(desc(enquiryForms.isActive), asc(enquiryForms.name)),
    ...(await loadChoices(tx, access)),
  }));

  return (
    <>
      <PageTitle title="Enquiry forms" />
      <p className="mb-6 max-w-prose text-stone-700">
        Each form has its own link and QR code. Share the link online, or print the code for the reception desk. Every
        answer arrives in your enquiries by itself.
      </p>
      {list.length > 0 && (
        <Card className="mb-6">
          <ul className="divide-y divide-stone-200">
            {list.map(({ form, branch, course, total }) => (
              <li key={form.id} className="py-3">
                <Link href={`/i/${slug}/enquiries/forms/${form.id}`} className="font-medium underline">{form.name}</Link>{" "}
                {!form.isActive && <Badge muted>Closed</Badge>}
                <p className="text-sm text-stone-600">
                  {branch}, {course ?? "all courses"}. Enquiries: {total}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <h2 className="mb-4 text-lg font-bold">Add a form</h2>
        {branchList.length === 0 ? (
          <Notice tone="info">Add a branch first. Each form sends its enquiries to one branch.</Notice>
        ) : (
          <ActionForm action={createFormLink.bind(null, slug)} submit="Create form">
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Form name" name="name" required maxLength={120} hint="Only you see this. For example Instagram" />
              <FormSelect label="Branch" name="branchId" required defaultValue={branchList[0].id}>
                {branchList.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </FormSelect>
              <FormSelect label="Course" name="courseId" defaultValue="">
                <option value="">Let them choose</option>
                {courseList.map((course) => (
                  <option key={course.id} value={course.id}>{course.name}</option>
                ))}
              </FormSelect>
            </div>
          </ActionForm>
        )}
      </Card>
    </>
  );
}
