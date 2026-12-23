import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { LiveCode } from "@/components/live-code";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";

export const metadata: Metadata = { title: "Staff code" };

/** Stays open on a screen at the branch, for staff to record when they start and finish. */
export default async function BranchCodePage({ params }: PageProps<"/i/[slug]/attendance/branch/[branchId]">) {
  const { slug, branchId } = await params;
  const { user, institute, canManageBranch } = await requireArea(slug, "salaries");
  requireId(branchId);
  const [branch] = await asUser(user.id, (tx) =>
    tx.select().from(branches).where(and(eq(branches.id, branchId), eq(branches.instituteId, institute.id), eq(branches.isActive, true))),
  );
  if (!branch || !canManageBranch(branch.id)) notFound();
  return (
    <>
      <PageTitle title={`Staff at ${branch.name}`}>
        <ButtonLink href={`/i/${slug}/attendance`} variant="secondary">Staff times</ButtonLink>
      </PageTitle>
      <Card className="mx-auto max-w-xl text-center">
        <LiveCode source={`/i/${slug}/code/branch/${branch.id}`} label="QR code for staff" />
        <p className="mt-3">Staff: scan when you start and when you finish</p>
        <p className="text-sm text-stone-600">Keep this page open at the reception. The code changes every 10 seconds</p>
      </Card>
    </>
  );
}
