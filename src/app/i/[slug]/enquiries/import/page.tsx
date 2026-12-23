import type { Metadata } from "next";
import { ListImport } from "@/components/list-import";
import { Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { enquiryHeadings } from "@/lib/enquiry-import";
import { importEnquiries } from "./actions";

export const metadata: Metadata = { title: "Import enquiries" };

export default async function ImportPage({ params }: PageProps<"/i/[slug]/enquiries/import">) {
  const { slug } = await params;
  const access = await requireArea(slug, "enquiries");
  const { branchList, courseList } = await asUser(access.user.id, (tx) => loadChoices(tx, access));
  return (
    <>
      <PageTitle title="Import enquiries" />
      {branchList.length === 0 ? (
        <Card><Notice tone="info">Add a branch first. Each enquiry belongs to one branch.</Notice></Card>
      ) : (
        <ListImport
          action={importEnquiries.bind(null, slug)} branches={branchList} one="enquiry" many="enquiries" headings={enquiryHeadings}
          example={["Asha Patil", "9876543210", "asha@example.com", courseList[0]?.name ?? "", "Wants evening classes", "Referral", "04/01/2027"]}
          needed="Name and phone are needed. Without a date to call on, they are on today's list."
          done={{ href: `/i/${slug}/enquiries`, label: "Open enquiries", text: "They are now in your list of people to call." }}
        />
      )}
    </>
  );
}
