import type { Metadata } from "next";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { EnquiryFields } from "@/components/enquiry-fields";
import { Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { manualSources, sourceLabels, staffOffersLabel } from "@/lib/enquiries";
import { today } from "@/lib/teaching";
import { createEnquiry } from "../actions";

export const metadata: Metadata = { title: "Add an enquiry" };

export default async function NewEnquiryPage({ params }: PageProps<"/i/[slug]/enquiries/new">) {
  const { slug } = await params;
  const access = await requireArea(slug, "enquiries");
  const { branchList, courseList } = await asUser(access.user.id, (tx) => loadChoices(tx, access));

  return (
    <>
      <PageTitle title="Add an enquiry" />
      <Card>
        {branchList.length === 0 ? (
          <Notice tone="info">Add a branch first. Every enquiry belongs to a branch.</Notice>
        ) : (
          <ActionForm action={createEnquiry.bind(null, slug)} submit="Save enquiry">
            <EnquiryFields courses={courseList} messageLabel="Notes" offersLabel={staffOffersLabel} />
            <div className="grid gap-4 sm:grid-cols-3">
              <FormSelect label="How did they reach you?" name="source" required defaultValue="walk_in">
                {manualSources.map((source) => (
                  <option key={source} value={source}>{sourceLabels[source]}</option>
                ))}
              </FormSelect>
              <FormSelect label="Branch" name="branchId" required defaultValue={branchList[0].id}>
                {branchList.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </FormSelect>
              <FormField
                label="Call on"
                name="nextCallOn"
                type="date"
                defaultValue={today(access.institute.timezone).date}
              />
            </div>
          </ActionForm>
        )}
      </Card>
    </>
  );
}
