import { sql, type SQL } from "drizzle-orm";
import { asUser } from "@/db";
import { getUser } from "@/lib/access";

/** The people who worked on a row, and the secrets of a phone, are not data about this person. */
const LEFT_OUT = [
  "institute_id", "decided_by", "marked_by", "received_by", "cancelled_by", "sorted_by", "issued_by", "invited_by",
  "credential_id", "public_key", "counter", "key_id", "link_id", "url", "next_check_at", "checked_at", "problem",
];

const mine = sql`select id from memberships where user_id = app_private.user_id()`;
const admitted = sql`select id from admissions where membership_id in (${mine})`;
const byMember = sql`t.membership_id in (${mine})`;
const byAdmission = sql`t.admission_id in (${admitted})`;

/** Every table with rows about one person. A name here is also its name in the file. */
const parts: Record<string, SQL> = {
  memberships: sql`t.user_id = app_private.user_id()`,
  admissions: byMember,
  fee_plans: byAdmission, payments: byAdmission, refunds: byAdmission,
  online_payments: sql`t.created_by = app_private.user_id()`,
  batch_members: byMember, attendance: byMember, submissions: byMember, attempts: byMember,
  attempt_answers: sql`t.attempt_id in (select id from attempts where membership_id in (${mine}))`,
  paper_results: byMember, certificates: byMember, live_class_joins: byMember,
  member_phones: byMember, staff_punches: byMember, leave_requests: byMember, staff_pay: byMember, staff_advances: byMember, salaries: byMember,
};

/** One file with what the site holds about the signed-in person, as far as they may see it. */
export async function GET() {
  const user = await getUser();
  if (!user) return new Response(null, { status: 401 });
  const data = await asUser(user.id, async (tx) => {
    const found: Record<string, unknown[]> = {};
    for (const [table, where] of Object.entries(parts)) {
      const { rows } = await tx.execute<{ row: unknown }>(
        sql`select to_jsonb(t) - ${sql.param(LEFT_OUT)}::text[] as row from ${sql.raw(table)} t where ${where}`,
      );
      if (rows.length > 0) found[table] = rows.map(({ row }) => row);
    }
    const { rows } = await tx.execute<{ id: string; name: string }>(sql`select id, name from institutes where id in (select institute_id from memberships where user_id = app_private.user_id())`);
    return { institutes: rows, ...found };
  });
  const file = { made_at: new Date().toISOString(), account: { name: user.name, email: user.email, created_at: user.createdAt }, ...data };
  return new Response(JSON.stringify(file, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="my-data.json"', "Cache-Control": "private, no-store" },
  });
}
