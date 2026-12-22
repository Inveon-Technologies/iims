import type { Fees } from "@/lib/fees";
import type { FormState } from "@/lib/forms";
import { formatMoney } from "@/lib/money";
import { ActionForm } from "./action-form";

/** What is due by today, or else the next instalment. The database works out the same amount itself. */
export function amountDue({ instalments }: Fees, today: string) {
  const unpaid = instalments.filter((item) => item.paidPaise < item.amountPaise);
  const due = unpaid.filter((item) => item.dueOn <= today);
  return (due.length > 0 ? due : unpaid.slice(0, 1)).reduce((sum, item) => sum + item.amountPaise - item.paidPaise, 0);
}

type Action = (everything: boolean) => Promise<FormState>;

/** One button for what is due, and one for the whole balance when that is more. */
export function PayOnline({ fees, today, action, verb }: { fees: Fees; today: string; action: Action; verb: string }) {
  const due = amountDue(fees, today);
  return (
    <div className="flex flex-wrap gap-3">
      <ActionForm action={action.bind(null, false)} submit={`${verb} ${formatMoney(due)}`} />
      {fees.balance > due && <ActionForm action={action.bind(null, true)} submit={`${verb} ${formatMoney(fees.balance)}`} />}
    </div>
  );
}
