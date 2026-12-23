import type { Metadata } from "next";
import { ListImport } from "@/components/list-import";
import { Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { headings } from "@/lib/student-import";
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
        <ListImport
          action={importStudents.bind(null, slug)} branches={branchList} one="student" many="students" headings={headings}
          example={["Asha Patil", "9876543210", "asha@example.com", "Ravi Patil", "9876500000", courseList[0].name, "", "04/01/2027", "12000", "01/02/2027", "", "Yes"]}
          needed="Name, phone, course and admission date are needed."
          done={{ href: `/i/${slug}/admissions`, label: "Open admissions", text: "On the Admissions page you can email everyone an invitation to sign in." }}
        />
      )}
    </>
  );
}
