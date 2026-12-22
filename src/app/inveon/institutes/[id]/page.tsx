import type { Metadata } from "next";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { onlinePayments, plans } from "@/db/schema";
import { requireId, requireInveon } from "@/lib/access";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { saveSubscription } from "../../actions";

export const metadata: Metadata = { title: "Institute" };

type Institute = {
  id: string; name: string; phone: string | null; email: string | null; created: string; owners: string | null; branches: number;
  students: number; plan_id: string | null; plan: string | null; student_limit: number; until: string; note: string | null;
};

export default async function InstitutePage({ params }: PageProps<"/inveon/institutes/[id]">) {
  const { id } = await params;
  const user = await requireInveon();
  requireId(id);
  const { institute, planList, paid } = await asUser(user.id, async (tx) => ({
    institute: (
      await tx.execute<Institute>(sql`select *, until::text, created_at::date::text as created from inveon_open_institute(${id})`)
    ).rows[0],
    planList: await tx.select({ id: plans.id, name: plans.name }).from(plans).orderBy(asc(plans.studentLimit)),
    paid: await tx
      .select()
      .from(onlinePayments)
      .where(and(eq(onlinePayments.instituteId, id), eq(onlinePayments.purpose, "subscription"), eq(onlinePayments.status, "paid")))
      .orderBy(desc(onlinePayments.paidAt))
      .limit(24),
  }));
  if (!institute) notFound();
  const facts: [string, string][] = [
    ["Owners", institute.owners ?? "None"],
    ["Phone", institute.phone ?? "Not given"],
    ["Contact email", institute.email ?? "Not given"],
    ["Joined on", formatDay(institute.created)],
    ["Open branches", String(institute.branches)],
    ["Students", `${institute.students} of ${institute.student_limit}`],
    ["Plan", institute.plan ?? "Free trial"],
    ["Last day", formatDay(institute.until)],
  ];
  return (
    <>
      <PageTitle title={institute.name} />
      <p className="-mt-4 mb-6 text-stone-600">The institute sees in its activity that you opened this page.</p>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <dl className="space-y-3">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-stone-600">{label}</dt>
                  <dd className="font-medium break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <h2 className="text-lg font-bold">Payments</h2>
            {paid.length === 0 && <p className="mt-2">No online payments yet.</p>}
            <ul className="divide-y divide-stone-200">
              {paid.map((payment) => (
                <li key={payment.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <span className="text-sm">
                    {planList.find((plan) => plan.id === payment.planId)?.name}, {payment.months === 1 ? "1 month" : `${payment.months} months`}
                    <span className="block text-stone-600">{formatDay(payment.paidAt!.toISOString().slice(0, 10))}, {payment.reference}</span>
                  </span>
                  <span className="tabular-nums">{formatMoney(payment.amountPaise)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <Card>
          <h2 className="mb-1 text-lg font-bold">Change the subscription</h2>
          <p className="mb-4 text-stone-700">For a bank transfer, a longer trial or a special price. Online payments do this by themselves.</p>
          <ActionForm action={saveSubscription.bind(null, id)} submit="Save subscription">
            <FormSelect label="Plan" name="planId" defaultValue={institute.plan_id ?? ""}>
              <option value="">Free trial</option>
              {planList.map((plan) => (
                <option key={plan.id} value={plan.id}>{plan.name}</option>
              ))}
            </FormSelect>
            <FormField label="Students allowed" name="studentLimit" type="number" required min={1} defaultValue={institute.student_limit} />
            <FormField label="Last day" name="until" type="date" required defaultValue={institute.until} />
            <FormField label="Note" name="note" maxLength={200} defaultValue={institute.note ?? ""} hint="Such as the bank reference. The institute can see it." />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
