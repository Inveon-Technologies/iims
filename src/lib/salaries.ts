import type { BasisItem, LeaveStatus, SalaryLine } from "@/db/schema";
import { formatMinutes } from "./attendance";
import { addMonths, formatMoney, moneyInput } from "./money";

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

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

/** One computed part of a salary in words, with how it was worked out. */
export function basisLabel({ kind, quantity = 0, rate = 0 }: BasisItem) {
  switch (kind) {
    case "monthly": return "Monthly salary";
    case "leave": return `Leave without pay, ${days(quantity)}`;
    case "hours": return `${formatMinutes(quantity)} at ${formatMoney(rate)} an hour`;
    case "classes": return `${quantity === 1 ? "1 class" : `${quantity} classes`} at ${formatMoney(rate)} each`;
    case "fees": return `${rate}% of ${formatMoney(quantity)} fees paid by own students`;
    case "pending": return "Left over from earlier salaries";
    case "advance": return "Advance taken back";
  }
}

type Pay = { monthlyPaise: number; hourPaise: number; classPaise: number; feePercent: number };

/** How someone is paid, such as "₹10,000 a month and ₹300 an hour", or null without any pay. */
export function payInWords({ monthlyPaise, hourPaise, classPaise, feePercent }: Pay) {
  const parts = [
    monthlyPaise > 0 && `${formatMoney(monthlyPaise)} a month`,
    hourPaise > 0 && `${formatMoney(hourPaise)} an hour`,
    classPaise > 0 && `${formatMoney(classPaise)} a class`,
    feePercent > 0 && `${feePercent}% of fees`,
  ].filter((part) => part !== false);
  return parts.length > 0 ? new Intl.ListFormat("en").format(parts) : null;
}

export const leaveLabels: Record<LeaveStatus, string> = {
  waiting: "Waiting for approval", paid: "Approved, with pay", unpaid: "Approved, without pay", declined: "Declined", withdrawn: "Taken back",
};
