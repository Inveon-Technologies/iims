import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches } from "@/db/schema";
import { requireInstitute } from "@/lib/access";

export const metadata: Metadata = { title: "Branches" };

export default async function BranchesPage({ params }: PageProps<"/i/[slug]/branches">) {
  const { slug } = await params;
  const { user, institute, isOwner, adminBranchIds } = await requireInstitute(slug);
  const list = await asUser(user.id, (tx) =>
    tx
      .select()
      .from(branches)
      .where(eq(branches.instituteId, institute.id))
      .orderBy(desc(branches.isActive), branches.name),
  );

  return (
    <>
      <PageTitle title="Branches">
        {isOwner && <ButtonLink href={`/i/${slug}/branches/new`}>Add a branch</ButtonLink>}
      </PageTitle>
      {list.length === 0 && <Card>No branches yet.</Card>}
      <ul className="grid gap-4 sm:grid-cols-2">
        {list.map((branch) => (
          <li key={branch.id}>
            <Card className="h-full">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-bold">
                  {branch.name} <span className="font-normal text-stone-600">{branch.code}</span>
                </h2>
                {!branch.isActive && <Badge muted>Closed</Badge>}
              </div>
              {branch.address && <p className="mt-2 text-sm whitespace-pre-line">{branch.address}</p>}
              <p className="mt-2 text-sm text-stone-600">
                {branch.latitude === null
                  ? "Attendance location not set"
                  : `Attendance allowed within ${branch.attendanceRadiusM} metres`}
              </p>
              {(isOwner || adminBranchIds.includes(branch.id)) && (
                <Link
                  href={`/i/${slug}/branches/${branch.id}`}
                  className="mt-3 inline-flex min-h-11 items-center text-sm text-teal-800 underline"
                >
                  Edit {branch.name}
                </Link>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
