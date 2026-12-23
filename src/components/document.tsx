import type { ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import { Card } from "./ui";

type Props = {
  kind: string;
  number: string;
  logo?: string | null;
  /** Who gives the document: a name, then smaller lines. Empty lines are left out. */
  from: string;
  lines: (string | null | undefined)[];
  amount: number;
  cancelled?: boolean;
  facts: [label: string, value: string][];
  tax?: [label: string, amount: number][];
  children?: ReactNode;
};

/** A receipt, refund, slip or invoice, on the screen and on paper. */
export function Document({ kind, number, logo, from, lines, amount, cancelled = false, facts, tax = [], children }: Props) {
  return (
    <Card className="sm:p-8 print:border-0">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
        <div className="flex min-w-0 items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- it is already small, and comes from the database */}
          {logo && <img src={logo} alt="" className="size-16 shrink-0 object-contain" />}
          <div className="min-w-0">
            <p className="text-xl font-semibold break-words">{from}</p>
            {lines.filter(Boolean).map((line) => (
              <p key={line} className="text-sm whitespace-pre-line text-stone-600">{line}</p>
            ))}
          </div>
        </div>
        <div className="sm:text-right">
          <h1 className="font-semibold">{kind}</h1>
          <p className="tabular-nums">{number}</p>
        </div>
      </div>
      <p className={`py-6 text-3xl font-semibold tabular-nums ${cancelled ? "text-stone-500 line-through" : ""}`}>{formatMoney(amount)}</p>
      <dl className="grid gap-4 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-stone-600">{label}</dt>
            <dd className="font-medium break-words whitespace-pre-line">{value}</dd>
          </div>
        ))}
      </dl>
      {tax.length > 0 && (
        <table className="mt-6 w-full border-t border-stone-200 text-sm">
          <tbody>
            {[...tax, ["Total", amount] as const].map(([label, value], index) => (
              <tr key={label} className={index === tax.length ? "border-t border-stone-300 font-semibold" : ""}>
                <th scope="row" className="py-1.5 text-left font-[inherit]">{label}</th>
                <td className="py-1.5 text-right tabular-nums">{formatMoney(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {children}
    </Card>
  );
}
