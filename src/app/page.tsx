import { and, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { SignOutButton } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { Badge, ButtonLink } from "@/components/ui";
import { asUser } from "@/db";
import { institutes, memberships, type MemberRole } from "@/db/schema";
import { getUser } from "@/lib/access";
import { roleLabels } from "@/lib/roles";

export default async function HomePage() {
  const user = await getUser();
  if (!user) {
    return (
      <AuthShell title="Run every branch of your institute in one place">
        <div className="flex gap-3">
          <ButtonLink href="/sign-up">Create an account</ButtonLink>
          <ButtonLink href="/sign-in" variant="secondary">
            Sign in
          </ButtonLink>
        </div>
      </AuthShell>
    );
  }

  const { list, staff } = await asUser(user.id, async (tx) => ({
    staff: (await tx.execute<{ staff: boolean }>(sql`select am_inveon_staff() as staff`)).rows[0].staff,
    list: await tx
      .select({
        id: institutes.id,
        name: institutes.name,
        slug: institutes.slug,
        roles: sql<MemberRole[]>`array_agg(distinct ${memberships.role})::text[]`,
      })
      .from(institutes)
      .innerJoin(memberships, eq(memberships.instituteId, institutes.id))
      .where(and(eq(memberships.userId, user.id), eq(memberships.status, "active")))
      .groupBy(institutes.id)
      .orderBy(institutes.name),
  }));

  return (
    <AuthShell title="Your institutes">
      {list.length === 0 ? (
        <p className="mb-6">
          You are not part of an institute yet. Create one, or open the invitation link your institute sent you.
        </p>
      ) : (
        <ul className="mb-6 space-y-3">
          {list.map((institute) => (
            <li key={institute.id}>
              <Link
                href={`/i/${institute.slug}`}
                className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-stone-200 bg-white px-4 py-3 hover:border-teal-700"
              >
                <span className="font-medium">{institute.name}</span>
                <span className="flex flex-wrap gap-1">
                  {institute.roles.map((role) => (
                    <Badge key={role}>{roleLabels[role]}</Badge>
                  ))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {staff && <ButtonLink href="/inveon" variant="secondary" className="mb-6">Inveon admin</ButtonLink>}
      <div className="flex items-center justify-between">
        <ButtonLink href="/institutes/new" variant={list.length ? "secondary" : "primary"}>
          Create an institute
        </ButtonLink>
        <SignOutButton />
      </div>
    </AuthShell>
  );
}
