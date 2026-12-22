import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { BranchFields } from "@/components/branch-fields";
import { Card, PageTitle } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { createBranch } from "../actions";

export const metadata: Metadata = { title: "Add a branch" };

export default async function NewBranchPage({ params }: PageProps<"/i/[slug]/branches/new">) {
  const { slug } = await params;
  await requireOwner(slug);
  return (
    <>
      <PageTitle title="Add a branch" />
      <Card>
        <ActionForm action={createBranch.bind(null, slug)} submit="Add branch">
          <BranchFields />
        </ActionForm>
      </Card>
    </>
  );
}
