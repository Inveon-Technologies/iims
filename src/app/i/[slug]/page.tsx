import { and, count, eq } from "drizzle-orm";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, memberships } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { roleLabels } from "@/lib/roles";

export default async function OverviewPage({ params }: PageProps<"/i/[slug]">) {
  const { slug } = await params;
  const { user, institute, roles, isOwner, canManagePeople } = await requireInstitute(slug);

  const { people, branchCount } = await asUser(user.id, async (tx) => ({
    people: await tx
      .select({ role: memberships.role, total: count() })
      .from(memberships)
      .where(and(eq(memberships.instituteId, institute.id), eq(memberships.status, "active")))
      .groupBy(memberships.role),
    branchCount: await tx.$count(branches, and(eq(branches.instituteId, institute.id), eq(branches.isActive, true))),
  }));
  const total = (role: string) => people.find((row) => row.role === role)?.total ?? 0;

  return (
    <>
      <PageTitle title="Overview">
        <span className="flex gap-1">
          {[...new Set(roles)].map((role) => (
            <Badge key={role}>{roleLabels[role]}</Badge>
          ))}
        </span>
      </PageTitle>
      {canManagePeople ? (
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ["Branches", branchCount],
            ["Branch admins", total("branch_admin")],
            ["Teachers", total("teacher")],
            ["Students", total("student")],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-stone-200 bg-white p-4">
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="mt-1 text-3xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Card>
          <p>You have joined {institute.name}. Your classes will appear here once your institute adds them.</p>
        </Card>
      )}
      {isOwner && branchCount === 0 && (
        <Card className="mt-6">
          <p className="mb-4">Add your first branch. After that you can invite its admin, teachers and students.</p>
          <ButtonLink href={`/i/${slug}/branches/new`}>Add a branch</ButtonLink>
        </Card>
      )}
    </>
  );
}
