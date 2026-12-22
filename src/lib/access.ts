import "server-only";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { asUser } from "@/db";
import { institutes, memberships } from "@/db/schema";
import { auth } from "./auth";

export const getUser = cache(async () => {
  const session = await auth().api.getSession({ headers: await headers() });
  return session?.user ?? null;
});

export async function requireUser() {
  return (await getUser()) ?? redirect("/sign-in");
}

/**
 * Loads an institute with the signed-in person's rights in it, or shows "not found".
 * These flags decide what the screens show. The database enforces the same rules itself.
 */
export const requireInstitute = cache(async (slug: string) => {
  const user = await requireUser();
  const rows = await asUser(user.id, (tx) =>
    tx
      .select({ institute: institutes, role: memberships.role, branchId: memberships.branchId })
      .from(institutes)
      .innerJoin(memberships, eq(memberships.instituteId, institutes.id))
      .where(and(eq(institutes.slug, slug), eq(memberships.userId, user.id), eq(memberships.status, "active"))),
  );
  if (rows.length === 0) notFound();

  const isOwner = rows.some((row) => row.role === "owner");
  const adminBranchIds = rows.flatMap((row) => (row.role === "branch_admin" && row.branchId ? [row.branchId] : []));
  return {
    user,
    institute: rows[0].institute,
    roles: rows.map((row) => row.role),
    isOwner,
    adminBranchIds,
    canManagePeople: isOwner || adminBranchIds.length > 0,
  };
});

/** Same as requireInstitute, for screens meant only for owners and branch admins. */
export async function requireManager(slug: string) {
  const access = await requireInstitute(slug);
  if (!access.canManagePeople) notFound();
  return access;
}

export async function requireOwner(slug: string) {
  const access = await requireInstitute(slug);
  if (!access.isOwner) notFound();
  return access;
}
