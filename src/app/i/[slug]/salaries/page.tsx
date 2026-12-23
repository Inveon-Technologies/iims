import type { Metadata } from "next";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { CircleCheck, Clock, Wallet } from "lucide-react";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Stat } from "@/components/stat";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, memberships, salaries, salaryCosts, staffPay } from "@/db/schema";
import { requireStaff } from "@/lib/access";
import { formatMoney } from "@/lib/money";
import { formatMonth, recentMonths, statusLabels } from "@/lib/salaries";
import { formatDay, today } from "@/lib/teaching";
import { Filters } from "../fees/tabs";
import { prepareSalaries } from "./actions";
import { SalaryTabs } from "./tabs";

export const metadata: Metadata = { title: "Salaries" };

export default async function SalariesPage({ params, searchParams }: PageProps<"/i/[slug]/salaries">) {
  const { slug } = await params;
  const { user, institute, can, canIn } = await requireStaff(slug);
  if (!can("salaries")) return <OwnSalaries slug={slug} userId={user.id} instituteId={institute.id} />;

  const months = recentMonths(today(institute.timezone).date);
  const query = await searchParams;
  const month = months.find((item) => item === query.month) ?? months[0];
  const { list, costs, missing, anyPay } = await asUser(user.id, async (tx) => ({
    list: await tx
      .select({ salary: salaries, branch: branches.name })
      .from(salaries)
      .innerJoin(branches, eq(branches.id, salaries.branchId))
      .where(and(eq(salaries.instituteId, institute.id), eq(salaries.month, month)))
      .orderBy(asc(salaries.status), asc(branches.name), asc(salaries.name), asc(salaries.createdAt)),
    costs: await tx
      .select()
      .from(salaryCosts)
      .where(and(eq(salaryCosts.instituteId, institute.id), eq(salaryCosts.month, month)))
      .orderBy(asc(salaryCosts.branch), asc(salaryCosts.name)),
    missing: await tx
      .select({ name: staffPay.name })
      .from(staffPay)
      .where(
        and(
          eq(staffPay.instituteId, institute.id),
          sql`(${staffPay.monthlyPaise} > 0 or ${staffPay.hourPaise} > 0 or ${staffPay.classPaise} > 0 or ${staffPay.feePercent} > 0)`,
          sql`not exists (select 1 from salaries s where s.membership_id = ${staffPay.membershipId} and s.month = ${month} and s.status <> 'cancelled')`,
        ),
      )
      .orderBy(asc(staffPay.name)),
    anyPay: (await tx.select({ id: staffPay.id }).from(staffPay).where(eq(staffPay.instituteId, institute.id)).limit(1)).length > 0,
  }));
  const paid = list.filter(({ salary }) => salary.status === "paid");
  const open = list.filter(({ salary }) => salary.status === "draft");
  const net = (items: typeof list) => formatMoney(items.reduce((total, { salary }) => total + salary.netPaise, 0));
  const byBranch = Map.groupBy(costs, (cost) => cost.branchId);

  return (
    <>
      <PageTitle title="Salaries" />
      <SalaryTabs slug={slug} current="months" />
      <Filters filters={[{ label: "Month", name: "month", value: month, options: months.map((id) => ({ id, name: formatMonth(id) })) }]} />
      {!anyPay && (
        <Card className="mb-6">
          <h2 className="mb-1 text-lg font-bold">Start with the pay</h2>
          <p className="mb-4 max-w-prose text-stone-700">
            Enter what each teacher earns by month, hour, class or share of the fees. After that, you prepare all salaries of a month with one button.
          </p>
          <ButtonLink href={`/i/${slug}/salaries/pay`}>Enter the pay</ButtonLink>
        </Card>
      )}
      {anyPay && (
        <dl className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          <Stat icon={Clock} label="To pay" value={net(open)} note={open.length === 1 ? "1 person" : `${open.length} people`} alert={open.length > 0} />
          <Stat icon={CircleCheck} label="Paid" value={net(paid)} note={paid.length === 1 ? "1 person" : `${paid.length} people`} />
        </dl>
      )}
      {missing.length > 0 && (
        <Card className="mb-6">
          <h2 className="mb-1 text-lg font-bold">Prepare {formatMonth(month)}</h2>
          <p className="mb-4 text-stone-700">
            No salary yet for {new Intl.ListFormat("en").format(missing.slice(0, 5).map(({ name }) => name))}
            {missing.length > 5 && ` and ${missing.length - 5} more`}. You check each one before you pay it.
          </p>
          <ActionForm action={prepareSalaries.bind(null, slug, month)} submit="Prepare salaries" />
        </Card>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <Card>
          <h2 className="mb-2 text-lg font-bold">{formatMonth(month)}</h2>
          {list.length === 0 && <p className="text-stone-600">No salaries in this month.</p>}
          <ul className="divide-y divide-stone-200">
            {list.map(({ salary, branch }) => (
              <li key={salary.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <Link href={`/i/${slug}/salaries/${salary.id}`} className="font-medium underline">{salary.name}</Link>{" "}
                  <Badge tone={salary.status === "draft" ? "alert" : salary.status === "paid" ? "normal" : "muted"}>{statusLabels[salary.status]}</Badge>
                  <p className="text-sm text-stone-600">
                    {salary.shares.length > 1 ? salary.shares.map((share) => `${share.branch} ${share.percent}%`).join(", ") : branch}
                    {salary.paidOn && `. ${salary.slipNo}, ${formatDay(salary.paidOn)}`}
                  </p>
                </div>
                <p className={`font-medium tabular-nums ${salary.status === "cancelled" ? "text-stone-500 line-through" : ""}`}>{formatMoney(salary.netPaise)}</p>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="flex items-center gap-2 text-lg font-bold"><Wallet aria-hidden className="size-5 text-teal-800" />What each branch paid</h2>
          {byBranch.size === 0 && <p className="mt-2 text-stone-600">This fills up when salaries are paid.</p>}
          <ul className="mt-2 divide-y divide-stone-200">
            {[...byBranch].map(([branchId, items]) => (
              <li key={branchId} className="py-3">
                <p className="flex justify-between gap-4 font-semibold">
                  {items[0].branch}
                  <span className="tabular-nums">{formatMoney(items.reduce((total, item) => total + item.amountPaise, 0))}</span>
                </p>
                <ul className="mt-1 text-sm text-stone-600">
                  {items.map((item) => (
                    <li key={item.salaryId} className="flex justify-between gap-4 py-0.5">
                      <span>
                        {item.name}{item.percent < 100 && `, ${item.percent}%`}
                        {!canIn("salaries", item.paidByBranchId) && " (paid by another branch)"}
                      </span>
                      <span className="tabular-nums">{formatMoney(item.amountPaise)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

/** What a teacher sees: their own slips. */
async function OwnSalaries({ slug, userId, instituteId }: { slug: string; userId: string; instituteId: string }) {
  const list = await asUser(userId, (tx) =>
    tx
      .select()
      .from(salaries)
      .where(
        and(
          eq(salaries.instituteId, instituteId),
          inArray(salaries.membershipId, tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, userId))),
        ),
      )
      .orderBy(desc(salaries.month), desc(salaries.number))
      .limit(60),
  );
  return (
    <>
      <PageTitle title="My salary" />
      <Card className="max-w-2xl">
        {list.length === 0 && <p>Your salary slips appear here when your salary is paid.</p>}
        <ul className="divide-y divide-stone-200">
          {list.map((salary) => (
            <li key={salary.id} className="flex items-center justify-between gap-4 py-3">
              <div>
                <Link href={`/i/${slug}/salaries/${salary.id}`} className="font-medium underline">{formatMonth(salary.month)}</Link>{" "}
                {salary.status === "cancelled" && <Badge muted>Cancelled</Badge>}
                <p className="text-sm text-stone-600">{salary.slipNo}, paid on {formatDay(salary.paidOn!)}</p>
              </div>
              <p className={`font-medium tabular-nums ${salary.status === "cancelled" ? "text-stone-500 line-through" : ""}`}>{formatMoney(salary.netPaise)}</p>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
