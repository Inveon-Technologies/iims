"use client";

import { useState } from "react";
import { formatMoney, methodLabels, moneyInput, staffMethods } from "@/lib/money";
import { FieldError, FormField, FormSelect } from "./action-form";

const Choice = ({ name, value, checked, onChange, children }: { name: string; value: string; checked: boolean; onChange: () => void; children: string }) => (
  <label className="flex min-h-11 items-center gap-2 py-1.5">
    <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="size-5 shrink-0 accent-teal-700" />
    {children}
  </label>
);

export function RefundFields({ left, today, canSend }: { left: number; today: string; canSend: boolean }) {
  const [online, setOnline] = useState(canSend);
  const [less, setLess] = useState(true);
  return (
    <>
      <FormField label="Amount to give back (₹)" name="amount" inputMode="decimal" required defaultValue={moneyInput(left)} hint={`Up to ${formatMoney(left)}`} />
      {canSend && (
        <fieldset>
          <legend className="text-sm font-medium">How the money goes back</legend>
          <Choice name="way" value="online" checked={online} onChange={() => setOnline(true)}>Online, to where it was paid from</Choice>
          <Choice name="way" value="self" checked={!online} onChange={() => setOnline(false)}>I give it back myself</Choice>
          <FieldError name="way" />
        </fieldset>
      )}
      {!online && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormSelect label="Given back by" name="method" defaultValue="cash">
            {staffMethods.map((method) => <option key={method} value={method}>{methodLabels[method]}</option>)}
          </FormSelect>
          <FormField label="Given back on" name="refundedOn" type="date" required max={today} defaultValue={today} />
          <FormField label="Reference" name="reference" maxLength={100} hint="Not needed for cash" />
        </div>
      )}
      <fieldset>
        <legend className="text-sm font-medium">The fees of the student</legend>
        <Choice name="fees" value="less" checked={less} onChange={() => setLess(true)}>Become less by this amount, for example when the student leaves</Choice>
        <Choice name="fees" value="same" checked={!less} onChange={() => setLess(false)}>Stay the same, so the student has to pay it again</Choice>
      </fieldset>
      <FormField label="Reason" name="reason" required maxLength={200} />
    </>
  );
}
