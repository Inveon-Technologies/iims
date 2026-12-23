"use client";

import { useState } from "react";
import { formatMoney, moneyInput, parseMoney, splitMonthly } from "@/lib/money";
import { states } from "@/lib/tax";
import { FieldError, FormField, FormSelect } from "./action-form";
import { Button, RowButton } from "./ui";

type Row = { key: number; dueOn: string; amount: string };
type Plan = {
  totalPaise: number;
  discountPaise: number;
  discountReason: string | null;
  instalments: { due_on: string; amount: number }[];
  taxState?: string | null;
};

const inputStyles = "min-h-11 w-full min-w-0 rounded-md border border-stone-400 bg-white px-2.5 text-base";
const toRows = (list: Plan["instalments"]): Row[] =>
  list.map((item, key) => ({ key, dueOn: item.due_on, amount: moneyInput(item.amount) }));

export function FeePlanFields({ plan, firstDay, withTax = false }: { plan?: Plan; firstDay: string; withTax?: boolean }) {
  const [total, setTotal] = useState(plan ? moneyInput(plan.totalPaise) : "");
  const [discount, setDiscount] = useState(plan?.discountPaise ? moneyInput(plan.discountPaise) : "");
  const [count, setCount] = useState(String(plan?.instalments.length || 1));
  const [start, setStart] = useState(plan?.instalments[0]?.due_on ?? firstDay);
  const [rows, setRows] = useState<Row[]>(() => toRows(plan?.instalments ?? []));

  const net = (parseMoney(total) ?? 0) - (parseMoney(discount || "0") ?? 0);
  const planned = rows.reduce((sum, row) => sum + (parseMoney(row.amount) ?? 0), 0);
  const parts = Number(count);
  const canSplit = net >= parts * 100 && Number.isInteger(parts) && parts >= 1 && parts <= 36 && start !== "";
  const change = (key: number, values: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Total fees (₹)"
          name="total"
          inputMode="decimal"
          required
          defaultValue={total}
          onChange={(event) => setTotal(event.target.value)}
        />
        <FormField
          label="Discount (₹)"
          name="discount"
          inputMode="decimal"
          defaultValue={discount}
          onChange={(event) => setDiscount(event.target.value)}
        />
      </div>
      <FormField label="Reason for the discount" name="discountReason" maxLength={200} defaultValue={plan?.discountReason ?? ""} />
      {withTax && (
        <FormSelect label="State of the student" name="taxState" defaultValue={plan?.taxState ?? ""} hint="Decides whether receipts show CGST and SGST, or IGST">
          <option value="">Same state as the branch</option>
          {Object.entries(states).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </FormSelect>
      )}
      <fieldset className="space-y-3 border-t border-stone-200 pt-4">
        <legend className="sr-only">Instalments</legend>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm font-medium">
            Number of instalments
            <input
              type="number"
              min={1}
              max={36}
              value={count}
              onChange={(event) => setCount(event.target.value)}
              className={`${inputStyles} mt-1.5`}
            />
          </label>
          <label className="text-sm font-medium">
            First due date
            <input type="date" value={start} onChange={(event) => setStart(event.target.value)} className={`${inputStyles} mt-1.5`} />
          </label>
        </div>
        <Button type="button" variant="secondary" disabled={!canSplit} onClick={() => setRows(toRows(splitMonthly(net, parts, start)))}>
          Split into equal months
        </Button>
        {rows.map((row, index) => (
          <div key={row.key} className="grid grid-cols-[9.5rem_1fr_auto] items-center gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              type="date"
              name="dueOn"
              required
              aria-label={`Date of instalment ${index + 1}`}
              value={row.dueOn}
              onChange={(event) => change(row.key, { dueOn: event.target.value })}
              className={inputStyles}
            />
            <input
              name="amount"
              inputMode="decimal"
              required
              aria-label={`Amount of instalment ${index + 1}`}
              value={row.amount}
              onChange={(event) => change(row.key, { amount: event.target.value })}
              className={inputStyles}
            />
            <RowButton
              type="button"
              aria-label={`Remove instalment ${index + 1}`}
              onClick={() => setRows(rows.filter((other) => other.key !== row.key))}
            >
              Remove
            </RowButton>
          </div>
        ))}
        <RowButton
          type="button"
          onClick={() =>
            setRows([
              ...rows,
              {
                key: Math.max(-1, ...rows.map((row) => row.key)) + 1,
                dueOn: "",
                amount: net > planned ? moneyInput(net - planned) : "",
              },
            ])
          }
        >
          Add an instalment
        </RowButton>
        {net > 0 && planned !== net && (
          <p className="text-sm text-stone-600" role="status">
            {planned < net
              ? `${formatMoney(net - planned)} is not in an instalment yet.`
              : `The instalments are ${formatMoney(planned - net)} too much.`}
          </p>
        )}
        <FieldError name="instalments" />
      </fieldset>
    </div>
  );
}
