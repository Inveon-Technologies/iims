import "server-only";
import { and, asc, eq } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { branches, courses } from "@/db/schema";

/** Open branches the person manages and open courses, for the lists in forms. */
export async function loadChoices(
  tx: Transaction,
  { institute, canManageBranch }: { institute: { id: string }; canManageBranch: (id: string) => boolean },
) {
  const branchList = await tx
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.instituteId, institute.id), eq(branches.isActive, true)))
    .orderBy(asc(branches.name));
  const courseList = await tx
    .select({ id: courses.id, name: courses.name })
    .from(courses)
    .where(and(eq(courses.instituteId, institute.id), eq(courses.isActive, true)))
    .orderBy(asc(courses.name));
  return { branchList: branchList.filter((branch) => canManageBranch(branch.id)), courseList };
}

export type Choice = { id: string; name: string };
