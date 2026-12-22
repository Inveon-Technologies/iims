import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { admissions } from "@/db/schema";

/** Students with an email who have no login and no invitation that still works. */
export const needsInvitation = and(
  isNull(admissions.membershipId),
  isNull(admissions.leftOn),
  isNotNull(admissions.email),
  sql`not exists (
    select 1 from invitations i where i.branch_id = ${admissions.branchId} and i.email = ${admissions.email}
      and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  )`,
  // Someone who already belongs to the branch is connected on their own page instead.
  sql`not exists (
    select 1 from member_directory m where m.branch_id = ${admissions.branchId} and m.email = ${admissions.email}
  )`,
);

export async function countWaiting(tx: Transaction, instituteId: string) {
  const [row] = await tx
    .select({ total: sql<number>`count(distinct (${admissions.branchId}, ${admissions.email}))::int` })
    .from(admissions)
    .where(and(eq(admissions.instituteId, instituteId), needsInvitation));
  return row.total;
}
