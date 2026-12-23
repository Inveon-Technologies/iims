import type { PaymentMethod } from "@/db/schema";

/** Amounts are whole numbers of paise everywhere, so that sums are always exact. */
export function parseMoney(text: string): number | null {
  const plain = text.replace(/[₹,\s]/g, "");
  return /^\d{1,9}(\.\d{1,2})?$/.test(plain) ? Math.round(Number(plain) * 100) : null;
}

export const formatMoney = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);

/** The amount as someone would type it. */
export const moneyInput = (paise: number) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

/** The same day some months later, or the last day of that month when it is shorter. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10);
}

/** Equal monthly instalments in whole rupees. The first one takes what is left over. */
export function splitMonthly(paise: number, count: number, firstDay: string) {
  const each = Math.floor(paise / count / 100) * 100;
  return Array.from({ length: count }, (_, index) => ({
    due_on: addMonths(firstDay, index),
    amount: index === 0 ? paise - each * (count - 1) : each,
  }));
}

export const methodLabels: Record<PaymentMethod, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  bank_transfer: "Bank transfer",
  cheque: "Cheque",
  online: "Online",
};
export const methods = Object.keys(methodLabels) as [PaymentMethod, ...PaymentMethod[]];
/** What staff can choose. An online payment writes its own receipt. */
export const staffMethods = methods.filter((method) => method !== "online") as [PaymentMethod, ...PaymentMethod[]];

export const refundLabels = { new: "Being sent", sent: "On its way", done: "Given back", failed: "Did not work" };
