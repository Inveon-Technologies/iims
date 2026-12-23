"use client";

import { useState } from "react";
import { formatMoney, parseMoney } from "@/lib/money";
import { FieldError } from "./action-form";
import { Button, RowButton } from "./ui";

type Row = { key: number; kind: string; label: string; amount: string };

const inputStyles = "min-h-11 w-full min-w-0 rounded-lg border border-stone-400 bg-white px-2.5 text-base";

/** Extra money and deductions, with the total worked out while typing. */
export function SalaryLines({ basis, lines }: { basis: { label: string; amount: number }[]; lines: Omit<Row, "key">[] }) {
  const [rows, setRows] = useState<Row[]>(() => lines.map((line, key) => ({ ...line, key })));
  const change = (key: number, values: Partial<Row>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));
  const add = (kind: string) => setRows([...rows, { key: Math.max(-1, ...rows.map((row) => row.key)) + 1, kind, label: "", amount: "" }]);
  const total = rows.reduce((sum, row) => sum + (parseMoney(row.amount) ?? 0) * (row.kind === "deduct" ? -1 : 1), basis.reduce((sum, item) => sum + item.amount, 0));

  return (
    <div className="space-y-3">
      {basis.map((item) => (
        <p key={item.label} className="flex justify-between gap-4">{item.label} <span className="tabular-nums">{formatMoney(item.amount)}</span></p>
      ))}
      {rows.map((row, index) => (
        <div key={row.key} className="grid grid-cols-[1fr_7rem_auto] items-center gap-2 border-t border-stone-200 pt-3">
          <input type="hidden" name="kind" value={row.kind} />
          <label className="col-span-3 -mb-1 text-sm font-medium" htmlFor={`line-${row.key}`}>{row.kind === "deduct" ? "Take away" : "Add"}</label>
          <input
            id={`line-${row.key}`} name="label" value={row.label} maxLength={80} onChange={(event) => change(row.key, { label: event.target.value })}
            placeholder={row.kind === "deduct" ? "For example Leave" : "For example Extra classes"} className={inputStyles}
          />
          <input
            name="amount" value={row.amount} inputMode="decimal" onChange={(event) => change(row.key, { amount: event.target.value })}
            aria-label={`Amount ${index + 1} in rupees`} placeholder="₹" className={`${inputStyles} text-right tabular-nums`}
          />
          <RowButton type="button" onClick={() => setRows(rows.filter((other) => other.key !== row.key))} aria-label={`Remove line ${index + 1}`}>
            Remove
          </RowButton>
        </div>
      ))}
      <FieldError name="lines" />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={rows.length >= 12} onClick={() => add("add")}>Add money</Button>
        <Button type="button" variant="secondary" disabled={rows.length >= 12} onClick={() => add("deduct")}>Take money away</Button>
      </div>
      <p className="flex justify-between gap-4 border-t border-stone-200 pt-3 text-lg font-bold">
        To pay <span className="tabular-nums">{formatMoney(total)}</span>
      </p>
    </div>
  );
}
