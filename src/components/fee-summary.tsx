import Link from "next/link";
import type { Fees } from "@/lib/fees";
import { formatMoney, methodLabels, refundLabels } from "@/lib/money";
import { formatDay } from "@/lib/teaching";
import { Badge, Card } from "./ui";

/** Totals, instalments and receipts of one admission. */
export function FeeSummary({ slug, fees, today }: { slug: string; fees: Fees; today: string }) {
  const { plan, instalments, receipts, refunds, net, paid, balance } = fees;
  const totals: [string, number][] = [
    ["To pay", net],
    ["Paid", paid],
    ["Balance", balance],
  ];
  return (
    <div className="space-y-6">
      <Card>
        <dl className="grid grid-cols-3 gap-3">
          {totals.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums sm:text-xl">{formatMoney(value)}</dd>
            </div>
          ))}
        </dl>
        {plan.discountPaise > 0 && (
          <p className="mt-3 text-sm text-stone-600">
            Fees {formatMoney(plan.totalPaise)}, less a discount of {formatMoney(plan.discountPaise)}: {plan.discountReason}
          </p>
        )}
      </Card>
      {instalments.length > 0 && (
        <Card>
          <h2 className="text-lg font-bold">Instalments</h2>
          <ul className="divide-y divide-stone-200">
            {instalments.map((item) => {
              const left = item.amountPaise - item.paidPaise;
              return (
                <li key={item.position} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span>{formatDay(item.dueOn)}</span>
                  <span className="flex items-center gap-3 tabular-nums">
                    {left === 0 ? (
                      <Badge>Paid</Badge>
                    ) : item.dueOn < today ? (
                      <Badge tone="alert">Overdue</Badge>
                    ) : item.dueOn === today ? (
                      <Badge tone="alert">Due today</Badge>
                    ) : null}
                    {formatMoney(item.amountPaise)}
                  </span>
                  {left > 0 && item.paidPaise > 0 && (
                    <span className="w-full text-sm text-stone-600">{formatMoney(left)} of this is still to pay</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <Card>
        <h2 className="text-lg font-bold">Receipts</h2>
        {receipts.length === 0 && <p className="mt-2 text-stone-700">No payments yet.</p>}
        <ul className="divide-y divide-stone-200">
          {receipts.map((receipt) => (
            <li key={receipt.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span>
                <Link href={`/i/${slug}/fees/receipts/${receipt.id}`} className="font-medium underline">
                  {receipt.receiptNo}
                </Link>{" "}
                {receipt.cancelledAt && <Badge muted>Cancelled</Badge>}
                <span className="block text-sm text-stone-600">
                  {formatDay(receipt.paidOn)}, {methodLabels[receipt.method]}
                </span>
              </span>
              <span className={`tabular-nums ${receipt.cancelledAt ? "text-stone-500 line-through" : ""}`}>
                {formatMoney(receipt.amountPaise)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {refunds.length > 0 && (
        <Card>
          <h2 className="text-lg font-bold">Money given back</h2>
          <ul className="divide-y divide-stone-200">
            {refunds.map((refund) => (
              <li key={refund.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>
                  <Link href={`/i/${slug}/fees/refunds/${refund.id}`} className="font-medium underline">{refund.refundNo}</Link>{" "}
                  {refund.cancelledAt ? <Badge muted>Cancelled</Badge> : refund.status !== "done" && <Badge tone="alert">{refundLabels[refund.status]}</Badge>}
                  <span className="block text-sm text-stone-600">{formatDay(refund.refundedOn)}, {methodLabels[refund.method]}</span>
                </span>
                <span className={`tabular-nums ${refund.cancelledAt ? "text-stone-500 line-through" : ""}`}>{formatMoney(refund.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
