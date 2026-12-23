import type { Metadata } from "next";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, onlinePayments, plans, subscriptionInvoices, subscriptions } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { formatDay } from "@/lib/dates";
import { inApp } from "@/lib/in-app";
import { formatMoney } from "@/lib/money";
import { inveonAccount } from "@/lib/online-payments";
import { gigabytes, planLimits } from "@/lib/plans";
import { today } from "@/lib/teaching";
import { payPlan } from "./actions";

export const metadata: Metadata = { title: "Subscription" };

export default async function SubscriptionPage({ params }: PageProps<"/i/[slug]/subscription">) {
  const { slug } = await params;
  const { user, institute } = await requireOwner(slug);
  const { current, used, storage, branchCount, offers, paid } = await asUser(user.id, async (tx) => ({
    current: (
      await tx
        .select({ subscription: subscriptions, plan: plans.name, limits: { branchLimit: plans.branchLimit, storageGb: plans.storageGb } })
        .from(subscriptions)
        .leftJoin(plans, eq(plans.id, subscriptions.planId))
        .where(eq(subscriptions.instituteId, institute.id))
    )[0],
    used: (await tx.execute<{ used: number }>(sql`select subscription_use(${institute.id}) as used`)).rows[0].used,
    storage: Number((await tx.execute<{ size: string }>(sql`select get_storage(${institute.id}) as size`)).rows[0].size),
    branchCount: await tx.$count(branches, and(eq(branches.instituteId, institute.id), eq(branches.isActive, true))),
    offers: await tx.select().from(plans).where(eq(plans.isActive, true)).orderBy(asc(plans.studentLimit), asc(plans.monthlyPaise)),
    paid: await tx
      .select({ payment: onlinePayments, plan: plans.name, invoiceNo: subscriptionInvoices.invoiceNo })
      .from(onlinePayments)
      .innerJoin(plans, eq(plans.id, onlinePayments.planId))
      .leftJoin(subscriptionInvoices, eq(subscriptionInvoices.id, onlinePayments.id))
      .where(and(eq(onlinePayments.instituteId, institute.id), eq(onlinePayments.purpose, "subscription"), eq(onlinePayments.status, "paid")))
      .orderBy(desc(onlinePayments.paidAt))
      .limit(24),
  }));
  const { subscription, plan, limits } = current;
  const ended = subscription.until < today(institute.timezone).date;
  const isApp = await inApp();
  const canPay = inveonAccount() !== null;
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: institute.timezone });

  if (offers.length === 0 && !plan) {
    return (
      <>
        <PageTitle title="Subscription" />
        <Card className="max-w-2xl">There are no plans to choose from yet. You can use everything without a limit until then.</Card>
      </>
    );
  }

  const facts: [string, string][] = [
    ["Plan", plan ?? "Free trial"],
    [ended ? "Ended on" : "Last day", formatDay(subscription.until)],
    ["Students", `${used} of ${subscription.studentLimit}`],
    ["Branches", limits?.branchLimit ? `${branchCount} of ${limits.branchLimit}` : String(branchCount)],
    ["Files", limits?.storageGb ? `${gigabytes(storage)} of ${limits.storageGb} GB` : `${gigabytes(storage)} GB`],
  ];
  return (
    <>
      <PageTitle title="Subscription" />
      <Card>
        <dl className="grid gap-3 sm:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {subscription.note && <p className="mt-4">Note from Inveon: {subscription.note}</p>}
        <p className="mt-4 text-sm text-stone-600">
          Students whose access is stopped, and those marked as left, do not count. When a subscription ends your data stays and
          daily work goes on, but you cannot add students.
        </p>
      </Card>
      {/* Apple and Google do not allow this to be sold in an app without their own payment system. */}
      {offers.length > 0 && !isApp && (
        <section className="mt-8">
          <h2 className="mb-1 text-lg font-bold">Plans</h2>
          <p className="mb-4 text-stone-700">
            Days you have not used are kept. If you change to another plan, they are carried over for what they were worth.
          </p>
          {!canPay && (
            <div className="mb-4">
              <Notice tone="info">Paying online is not open yet. Please contact Inveon to choose a plan.</Notice>
            </div>
          )}
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {offers.map((offer) => (
              <li key={offer.id}>
                <Card className="flex h-full flex-col">
                  <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                    {offer.name} {offer.id === subscription.planId && !ended && <Badge>Your plan</Badge>}
                  </h3>
                  <p className="mb-4 text-stone-700">Up to {offer.studentLimit.toLocaleString("en-IN")} students{planLimits(offer) && `. ${planLimits(offer)}`}</p>
                  {used > offer.studentLimit || (offer.branchLimit !== null && branchCount > offer.branchLimit) ? (
                    <p className="mt-auto text-sm text-stone-600">You have more {used > offer.studentLimit ? "students" : "branches"} than this plan allows.</p>
                  ) : (
                    canPay && (
                      <div className="mt-auto space-y-3">
                        <ActionForm action={payPlan.bind(null, slug, offer.id, 1)} submit={`${formatMoney(offer.monthlyPaise)} for 1 month`} />
                        {offer.yearlyPaise && (
                          <ActionForm action={payPlan.bind(null, slug, offer.id, 12)} submit={`${formatMoney(offer.yearlyPaise)} for 12 months`} />
                        )}
                      </div>
                    )
                  )}
                  {!canPay && <p className="mt-auto font-medium">{formatMoney(offer.monthlyPaise)} for 1 month</p>}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}
      {paid.length > 0 && (
        <Card className="mt-8">
          <h2 className="text-lg font-bold">Payments</h2>
          <ul className="divide-y divide-stone-200">
            {paid.map(({ payment, plan: name, invoiceNo }) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>
                  {name}, {payment.months === 1 ? "1 month" : `${payment.months} months`}
                  <span className="block text-sm text-stone-600">
                    {day.format(payment.paidAt!)}, {payment.reference}
                    {invoiceNo && <>, <Link href={`/i/${slug}/subscription/invoices/${payment.id}`} className="underline">Invoice {invoiceNo}</Link></>}
                  </span>
                </span>
                <span className="tabular-nums">{formatMoney(payment.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
