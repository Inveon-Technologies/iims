import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { asUser } from "@/db";
import { institutes, memberships, type StaffArea } from "@/db/schema";
import { auth } from "./auth";
import { hasSecondStep } from "./devices";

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
      .select({ id: memberships.id, institute: institutes, role: memberships.role, branchId: memberships.branchId, areas: memberships.areas })
      .from(institutes)
      .innerJoin(memberships, eq(memberships.instituteId, institutes.id))
      .where(and(eq(institutes.slug, slug), eq(memberships.userId, user.id), eq(memberships.status, "active"))),
  );
  if (rows.length === 0) notFound();
  if (rows[0].institute.staffTwoStep && rows.some((row) => row.role !== "student" && row.role !== "teacher") && !(await hasSecondStep(user))) {
    redirect("/account/security?needed=1");
  }

  const isOwner = rows.some((row) => row.role === "owner");
  const adminBranchIds = rows.flatMap((row) => (row.role === "branch_admin" && row.branchId ? [row.branchId] : []));
  const teacherBranchIds = rows.flatMap((row) => (row.role === "teacher" && row.branchId ? [row.branchId] : []));
  const canManageBranch = (branchId: string) => isOwner || adminBranchIds.includes(branchId);
  // A team member without a branch works for all of them.
  const canIn = (area: StaffArea, branchId: string) =>
    canManageBranch(branchId) || rows.some((row) => row.areas.includes(area) && (row.branchId === null || row.branchId === branchId));
  return {
    user,
    institute: rows[0].institute,
    roles: rows.map((row) => row.role),
    /** The memberships of the person, one for each branch. */
    ownIds: rows.map((row) => row.id),
    isOwner,
    adminBranchIds,
    teacherBranchIds,
    isStaff: rows.some((row) => row.role !== "student"),
    canManagePeople: isOwner || adminBranchIds.length > 0,
    canManageBranch,
    /** Whether the person does this kind of work in any branch. */
    can: (area: StaffArea) => isOwner || adminBranchIds.length > 0 || rows.some((row) => row.areas.includes(area)),
    canIn,
    /** Runs the teaching of a branch, for every batch in it. */
    canTeachIn: (branchId: string) => canIn("teaching", branchId),
  };
});

/** Same as requireInstitute, for screens meant only for owners and branch admins. */
export async function requireManager(slug: string) {
  const access = await requireInstitute(slug);
  if (!access.canManagePeople) notFound();
  return access;
}

/** For screens of one kind of work. In what it returns, canManageBranch is about that work only. */
export async function requireArea(slug: string, area: StaffArea) {
  const access = await requireInstitute(slug);
  if (!access.can(area)) notFound();
  return { ...access, canManageBranch: (branchId: string) => access.canIn(area, branchId) };
}

/** For screens meant for everyone except students. */
export async function requireStaff(slug: string) {
  const access = await requireInstitute(slug);
  if (!access.isStaff) notFound();
  return access;
}

/** Shows "not found" for an address whose id is not even well formed. */
export function requireId(id: string) {
  return z.uuid().safeParse(id).success ? id : notFound();
}

export async function requireOwner(slug: string) {
  const access = await requireInstitute(slug);
  if (!access.isOwner) notFound();
  return access;
}

/** For Inveon's own staff. Every function and table behind their screens checks the same thing itself. */
export const requireInveon = cache(async () => {
  const user = await requireUser();
  const { rows } = await asUser(user.id, (tx) => tx.execute<{ staff: boolean }>(sql`select am_inveon_staff() as staff`));
  return rows[0].staff ? user : notFound();
});
