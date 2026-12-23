import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { batches, branches, type NoticeAudience } from "@/db/schema";

export const audienceLabels: Record<NoticeAudience, string> = { everyone: "Everyone", students: "Students only", staff: "Staff only" };

export async function countUnread(tx: Transaction, instituteId: string) {
  const { rows } = await tx.execute<{ total: number }>(sql`select unread_notices(${instituteId}) as total`);
  return rows[0].total;
}

/** The branches and batches a person may write to. */
export async function loadPlaces(tx: Transaction, instituteId: string, canManageBranch: (id: string) => boolean) {
  const branchList = await tx
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.instituteId, instituteId), eq(branches.isActive, true)))
    .orderBy(asc(branches.name));
  const batchList = await tx
    .select({ id: batches.id, name: batches.name })
    .from(batches)
    .where(and(eq(batches.instituteId, instituteId), eq(batches.isActive, true), sql`${batches.id} in (select app_private.led_batches())`))
    .orderBy(asc(batches.name));
  return { branchList: branchList.filter(({ id }) => canManageBranch(id)), batchList };
}
