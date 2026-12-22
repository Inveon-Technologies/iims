import type { SalaryLine } from "@/db/schema";
import { addMonths, moneyInput } from "./money";

const monthFormat = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

/** A month given by its first day, such as "December 2026". */
export const formatMonth = (day: string) => monthFormat.format(new Date(`${day}T00:00:00Z`));

/** The first days of this month and the eleven before it, newest first. */
export const recentMonths = (today: string) => {
  const first = `${today.slice(0, 7)}-01`;
  return Array.from({ length: 12 }, (_, index) => addMonths(first, -index));
};

/** A saved line as the form shows it, with the sign as its own choice. */
export const toLineRow = ({ label, amount }: SalaryLine) => ({
  kind: amount < 0 ? "deduct" : "add", label, amount: moneyInput(Math.abs(amount)),
});

export const statusLabels = { draft: "Not paid yet", paid: "Paid", cancelled: "Cancelled" } as const;
