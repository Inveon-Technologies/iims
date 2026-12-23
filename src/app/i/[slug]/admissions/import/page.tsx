import type { Metadata } from "next";
import { StudentImport } from "@/components/student-import";
import { Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { importStudents } from "./actions";

export const metadata: Metadata = { title: "Import students" };

export default async function ImportPage({ params }: PageProps<"/i/[slug]/admissions/import">) {
  const { slug } = await params;
  const access = await requireArea(slug, "admissions");
  const { branchList, courseList } = await asUser(access.user.id, (tx) => loadChoices(tx, access));
  return (
    <>
      <PageTitle title="Import students" />
      {branchList.length === 0 || courseList.length === 0 ? (
        <Card>
          <Notice tone="info">An import needs an open branch and a course. The institute owner can add both.</Notice>
        </Card>
      ) : (
        <StudentImport slug={slug} action={importStudents.bind(null, slug)} branches={branchList} courses={courseList.map(({ name }) => name)} />
      )}
    </>
  );
}
