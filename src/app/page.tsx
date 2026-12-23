import { and, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { Landing } from "@/components/landing";
import { Badge, ButtonLink } from "@/components/ui";
import { asUser } from "@/db";
import { institutes, memberships, type MemberRole } from "@/db/schema";
import { getUser } from "@/lib/access";
import { inApp } from "@/lib/in-app";
import { roleLabels } from "@/lib/roles";

export default async function HomePage() {
  const user = await getUser();
  const isApp = await inApp();
  // Someone who has the app needs no tour of it.
  if (!user && isApp) redirect("/sign-in");
  if (!user) return <Landing />;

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
          You are not part of an institute yet. {isApp ? "Open" : "Create one, or open"} the invitation link your institute sent you.
        </p>
      ) : (
        <ul className="mb-6 space-y-3">
          {list.map((institute) => (
            <li key={institute.id}>
              <Link
                href={`/i/${institute.slug}`}
                className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-5 py-4 shadow-card hover:border-teal-700"
              >
                <span className="font-bold">{institute.name}</span>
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
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        {/* A new institute is set up on a computer. Apple and Google also ask that what it costs is not sold in the app. */}
        {!isApp && (
          <ButtonLink href="/institutes/new" variant={list.length ? "secondary" : "primary"}>
            Create an institute
          </ButtonLink>
        )}
        <span className="flex flex-wrap gap-x-4">
          <Link href="/account" className="inline-flex min-h-11 items-center text-sm text-stone-700 underline">My account</Link>
          <Link href="/account/security" className="inline-flex min-h-11 items-center text-sm text-stone-700 underline">Sign-in and data</Link>
          {!isApp && <Link href="/app" className="inline-flex min-h-11 items-center text-sm text-stone-700 underline">Android app</Link>}
        </span>
        <SignOutButton />
      </div>
    </AuthShell>
  );
}
