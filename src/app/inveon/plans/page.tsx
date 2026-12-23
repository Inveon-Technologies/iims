import type { Metadata } from "next";
import { asc, desc } from "drizzle-orm";
import { ActionForm, FormField } from "@/components/action-form";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { inveonDetails, plans, trialSettings } from "@/db/schema";
import { requireInveon } from "@/lib/access";
import { formatMoney, moneyInput } from "@/lib/money";
import { planLimits } from "@/lib/plans";
import { saveInveonDetails, savePlan, saveTrial, setPlanActive } from "../actions";

export const metadata: Metadata = { title: "Plans" };

type Plan = typeof plans.$inferSelect;

function PlanFields({ plan }: { plan?: Plan }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField label="Plan name" name="name" required maxLength={60} defaultValue={plan?.name} />
      <FormField label="Students allowed" name="studentLimit" type="number" required min={1} defaultValue={plan?.studentLimit} />
      <FormField label="Price for 1 month (₹)" name="monthlyPaise" inputMode="decimal" required defaultValue={plan && moneyInput(plan.monthlyPaise)} />
      <FormField
        label="Price for 12 months (₹)"
        name="yearlyPaise"
        inputMode="decimal"
        hint="Leave empty to offer months only"
        defaultValue={plan?.yearlyPaise ? moneyInput(plan.yearlyPaise) : ""}
      />
      <FormField label="Branches allowed" name="branchLimit" type="number" min={1} hint="Leave empty for no limit" defaultValue={plan?.branchLimit ?? ""} />
      <FormField label="Storage for files (GB)" name="storageGb" type="number" min={1} hint="Leave empty for no limit" defaultValue={plan?.storageGb ?? ""} />
    </div>
  );
}

export default async function PlansPage() {
  const user = await requireInveon();
  const { list, trial, details } = await asUser(user.id, async (tx) => ({
    list: await tx.select().from(plans).orderBy(desc(plans.isActive), asc(plans.studentLimit), asc(plans.name)),
    trial: (await tx.select().from(trialSettings))[0],
    details: (await tx.select().from(inveonDetails))[0],
  }));
  return (
    <>
      <PageTitle title="Plans" />
      <div className="max-w-2xl space-y-6">
        {!list.some((plan) => plan.isActive) && (
          <Notice tone="info">
            No plan is open, so no limits apply to any institute. They start as soon as you open the first plan.
          </Notice>
        )}
        {list.map((plan) => (
          <Card key={plan.id}>
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">
              {plan.name} {!plan.isActive && <Badge muted>Closed</Badge>}
            </h2>
            <p className="text-stone-700">
              Up to {plan.studentLimit.toLocaleString("en-IN")} students, {formatMoney(plan.monthlyPaise)} for 1 month
              {plan.yearlyPaise && `, ${formatMoney(plan.yearlyPaise)} for 12 months`}
              {planLimits(plan) && `. ${planLimits(plan)}`}
            </p>
            <details>
              <summary className="cursor-pointer py-2.5 text-teal-800 underline">Change {plan.name}</summary>
              <div className="mt-2 space-y-4">
                <ActionForm action={savePlan.bind(null, plan.id)} submit="Save plan">
                  <PlanFields plan={plan} />
                </ActionForm>
                <p className="text-sm text-stone-600">Institutes that have this plan keep it until the end, also when it is closed.</p>
                <ActionForm action={setPlanActive.bind(null, plan.id, !plan.isActive)} submit={plan.isActive ? "Close plan" : "Open plan again"} />
              </div>
            </details>
          </Card>
        ))}
        <Card>
          <h2 className="mb-4 text-lg font-bold">Add a plan</h2>
          <ActionForm key={list.length} action={savePlan.bind(null, null)} submit="Add plan">
            <PlanFields />
          </ActionForm>
        </Card>
        <Card>
          <h2 className="mb-4 text-lg font-bold">Free trial for new institutes</h2>
          <ActionForm action={saveTrial} submit="Save trial">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Days" name="days" type="number" required min={1} max={365} defaultValue={trial.days} />
              <FormField label="Students allowed in the trial" name="studentLimit" type="number" required min={1} defaultValue={trial.studentLimit} />
            </div>
          </ActionForm>
        </Card>
        <Card>
          <h2 className="mb-1 text-lg font-bold">Invoices to institutes</h2>
          <p className="mb-4 text-stone-700">
            Each subscription payment gets an invoice once these details are saved. Plan prices include GST. Without a GST number the invoice shows no tax.
          </p>
          <ActionForm action={saveInveonDetails} submit="Save invoice details">
            <FormField label="Registered name" name="legalName" required maxLength={200} defaultValue={details.legalName ?? ""} />
            <FormField label="Address" name="address" maxLength={500} defaultValue={details.address ?? ""} />
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="GST number" name="gstin" maxLength={20} defaultValue={details.gstin ?? ""} />
              <FormField label="GST rate (%)" name="rate" inputMode="decimal" required defaultValue={details.rate} />
              <FormField label="Service code (SAC)" name="sac" inputMode="numeric" required maxLength={8} defaultValue={details.sac} />
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
