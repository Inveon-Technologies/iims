import type { Metadata } from "next";
import { and, asc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import Link from "next/link";
import { PrintButton } from "@/components/print-button";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, payments, refunds, type PaymentMethod } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { addMonths, formatMoney, methodLabels, methods } from "@/lib/money";
import { formatDay, today } from "@/lib/teaching";
import { FeeTabs, Filters } from "../tabs";

export const metadata: Metadata = { title: "Collection report" };

const monthName = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function ReportPage({ params, searchParams }: PageProps<"/i/[slug]/fees/report">) {
  const { slug } = await params;
  const { user, institute, canManageBranch } = await requireArea(slug, "fees");
  const query = await searchParams;
  const asked = typeof query.month === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(query.month) ? query.month : null;
  const thisMonth = today(institute.timezone).date.slice(0, 7);
  const month = asked ?? thisMonth;
  const first = `${month}-01`;

  const { rows, branchList, branchId, back } = await asUser(user.id, async (tx) => {
    const branchList = (
      await tx.select({ id: branches.id, name: branches.name }).from(branches)
        .where(eq(branches.instituteId, institute.id)).orderBy(asc(branches.name))
    ).filter((branch) => canManageBranch(branch.id));
    const branchId = branchList.find((branch) => branch.id === query.branch)?.id ?? "";
    const rows = await tx
      .select({ day: payments.paidOn, method: payments.method, total: sql`sum(${payments.amountPaise})`.mapWith(Number) })
      .from(payments)
      .where(
        and(
          eq(payments.instituteId, institute.id),
          isNull(payments.cancelledAt),
          gte(payments.paidOn, first),
          lt(payments.paidOn, addMonths(first, 1)),
          branchId ? eq(payments.branchId, branchId) : undefined,
        ),
      )
      .groupBy(payments.paidOn, payments.method)
      .orderBy(asc(payments.paidOn));
    const [{ back }] = await tx
      .select({ back: sql`coalesce(sum(${refunds.amountPaise}), 0)`.mapWith(Number) })
      .from(refunds)
      .where(
        and(
          eq(refunds.instituteId, institute.id),
          isNull(refunds.cancelledAt),
          isNotNull(refunds.paymentId),
          gte(refunds.refundedOn, first),
          lt(refunds.refundedOn, addMonths(first, 1)),
          branchId ? eq(refunds.branchId, branchId) : undefined,
        ),
      );
    return { rows, branchList, branchId, back };
  });

  const days = [...new Set(rows.map((row) => row.day))];
  const used = methods.filter((method) => rows.some((row) => row.method === method));
  const sum = (day?: string, method?: PaymentMethod) =>
    rows.reduce((total, row) => total + ((!day || row.day === day) && (!method || row.method === method) ? row.total : 0), 0);
  const link = (step: number) =>
    `?${new URLSearchParams({ month: addMonths(first, step).slice(0, 7), ...(branchId && { branch: branchId }) })}`;
  const cell = "py-3 pl-4 text-right tabular-nums whitespace-nowrap";
  const branchName = branchList.find((branch) => branch.id === branchId)?.name;

  return (
    <>
      <PageTitle title="Fees" />
      <FeeTabs slug={slug} current="report" />
      <Filters
        filters={[{ label: "Branch", name: "branch", value: branchId, all: "All branches", options: branchList }]}
        keep={{ month }}
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">
            {monthName.format(new Date(`${first}T00:00:00Z`))}
            {branchName && `, ${branchName}`}
          </h2>
          <div className="flex gap-3 print:hidden">
            <ButtonLink href={link(-1)} variant="secondary">Earlier</ButtonLink>
            {month < thisMonth && <ButtonLink href={link(1)} variant="secondary">Later</ButtonLink>}
          </div>
        </div>
        <p className="mt-2 text-3xl font-semibold tabular-nums">{formatMoney(sum())}</p>
        <p className="text-sm text-stone-600">collected, without cancelled receipts</p>
        {back > 0 && (
          <p className="mt-2">
            {formatMoney(back)} was given back in this month, so {formatMoney(sum() - back)} is left. <Link href={`/i/${slug}/fees/refunds`} className="underline print:hidden">See the refunds</Link>
          </p>
        )}
        {rows.length > 0 && (
          <div className="mt-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-300 text-stone-600">
                  <th scope="col" className="py-2 text-left font-medium">Day</th>
                  {used.map((method) => (
                    <th key={method} scope="col" className="py-2 pl-4 text-right font-medium">{methodLabels[method]}</th>
                  ))}
                  <th scope="col" className="py-2 pl-4 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {days.map((day) => (
                  <tr key={day}>
                    <th scope="row" className="py-3 text-left font-normal whitespace-nowrap">
                      <Link
                        href={`/i/${slug}/fees/receipts?${new URLSearchParams({ day, ...(branchId && { branch: branchId }) })}`}
                        className="underline"
                      >
                        {formatDay(day)}
                      </Link>
                    </th>
                    {used.map((method) => (
                      <td key={method} className={cell}>{sum(day, method) ? formatMoney(sum(day, method)) : ""}</td>
                    ))}
                    <td className={`${cell} font-medium`}>{formatMoney(sum(day))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-stone-300 font-semibold">
                  <th scope="row" className="py-3 text-left">Month</th>
                  {used.map((method) => (
                    <td key={method} className={cell}>{formatMoney(sum(undefined, method))}</td>
                  ))}
                  <td className={cell}>{formatMoney(sum())}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
      {rows.length > 0 && (
        <div className="mt-4 print:hidden">
          <PrintButton>Print or save as PDF</PrintButton>
        </div>
      )}
    </>
  );
}
