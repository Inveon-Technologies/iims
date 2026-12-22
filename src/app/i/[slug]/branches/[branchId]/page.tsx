import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { BranchFields } from "@/components/branch-fields";
import { Button, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { setBranchActive, updateBranch } from "../actions";

export const metadata: Metadata = { title: "Edit branch" };

export default async function BranchPage({ params }: PageProps<"/i/[slug]/branches/[branchId]">) {
  const { slug, branchId } = await params;
  const { user, institute, isOwner, adminBranchIds } = await requireManager(slug);
  if (!z.uuid().safeParse(branchId).success) notFound();
  if (!isOwner && !adminBranchIds.includes(branchId)) notFound();
  const [branch] = await asUser(user.id, (tx) =>
    tx
      .select()
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.instituteId, institute.id))),
  );
  if (!branch) notFound();

  return (
    <>
      <PageTitle title={branch.name} />
      <Card>
        <ActionForm action={updateBranch.bind(null, slug, branch.id)} submit="Save branch">
          <BranchFields branch={branch} />
        </ActionForm>
      </Card>
      {isOwner && (
        <Card className="mt-6">
          <h2 className="text-lg font-bold">{branch.isActive ? "Close this branch" : "Reopen this branch"}</h2>
          <p className="mt-1 mb-4 text-sm text-stone-600">
            {branch.isActive
              ? "Its records stay, but nobody new can be invited to it. You can reopen it at any time."
              : "People can be invited to it again."}
          </p>
          <form action={setBranchActive.bind(null, slug, branch.id, !branch.isActive)}>
            <Button variant="secondary">{branch.isActive ? "Close branch" : "Reopen branch"}</Button>
          </form>
        </Card>
      )}
    </>
  );
}
