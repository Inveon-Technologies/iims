import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { feeInstalments, feePlans, payments, refunds } from "@/db/schema";

/** The fee plan of one admission, how much of each instalment is paid, and the receipts. */
export async function loadFees(tx: Transaction, admissionId: string) {
  const [plan] = await tx.select().from(feePlans).where(eq(feePlans.admissionId, admissionId));
  if (!plan) return null;
  const instalments = await tx
    .select()
    .from(feeInstalments)
    .where(eq(feeInstalments.admissionId, admissionId))
    .orderBy(asc(feeInstalments.position));
  const receipts = await tx
    .select()
    .from(payments)
    .where(eq(payments.admissionId, admissionId))
    .orderBy(desc(payments.number));
  const refundList = await tx.select().from(refunds).where(eq(refunds.admissionId, admissionId)).orderBy(desc(refunds.number));
  const net = plan.totalPaise - plan.discountPaise;
  const paid = instalments.reduce((sum, item) => sum + item.paidPaise, 0);
  return { plan, instalments, receipts, refunds: refundList, net, paid, balance: net - paid };
}

export type Fees = NonNullable<Awaited<ReturnType<typeof loadFees>>>;

/** What is unpaid up to a day, and by how many students, as far as the person may see. */
export async function loadDue(tx: Transaction, instituteId: string, day: string) {
  const { rows } = await tx.execute<{ due: string; students: number }>(sql`
    select coalesce(sum(amount_paise - paid_paise), 0) as due, count(distinct admission_id)::int as students
    from fee_instalments
    where institute_id = ${instituteId} and due_on <= ${day} and paid_paise < amount_paise
  `);
  return { due: Number(rows[0].due), students: rows[0].students };
}
