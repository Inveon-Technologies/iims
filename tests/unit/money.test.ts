import { expect, test } from "vitest";
import { feePlanForm, paymentForm } from "@/lib/forms";
import { addMonths, formatMoney, parseMoney, splitMonthly } from "@/lib/money";

test("amounts are read exactly and refused when unclear", () => {
  expect(parseMoney("₹ 25,000")).toBe(2_500_000);
  expect(parseMoney("19.99")).toBe(1999);
  expect(parseMoney("1.1")).toBe(110);
  for (const bad of ["", "-5", "1.234", "abc", "1e5", "9999999999"]) expect(parseMoney(bad), bad).toBeNull();
  expect(formatMoney(12_500_000)).toBe("₹1,25,000");
  expect(formatMoney(150)).toBe("₹1.50");
});

test("months keep the day, or use the last one", () => {
  expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
  expect(addMonths("2027-01-31", 2)).toBe("2027-03-31");
  expect(addMonths("2027-12-05", 1)).toBe("2028-01-05");
  expect(addMonths("2027-01-01", -1)).toBe("2026-12-01");
});

test("equal instalments always add up", () => {
  const parts = splitMonthly(1_000_050, 3, "2027-01-31");
  expect(parts.map((part) => part.amount)).toEqual([333_450, 333_300, 333_300]);
  expect(parts.map((part) => part.due_on)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
});

const problems = (values: Record<string, unknown>) =>
  feePlanForm.safeParse({ total: "1000", dueOn: ["2027-01-01"], amount: ["1000"], ...values }).error?.issues.map((issue) => issue.path[0]);

test("a fee plan is checked before it is saved", () => {
  expect(problems({})).toBeUndefined();
  expect(problems({ discount: "100", amount: ["900"] })).toEqual(["discountReason"]);
  expect(problems({ discount: "2000", discountReason: "Gift" })).toEqual(["discount"]);
  expect(problems({ amount: ["999"] })).toEqual(["instalments"]);
  expect(problems({ dueOn: [], amount: [] })).toEqual(["instalments"]);
  expect(problems({ dueOn: ["2027-02-01", "2027-01-01"], amount: ["500", "500"] })).toEqual(["instalments"]);
  expect(problems({ total: "0" })).toEqual(["total"]);
});

test("only cash needs no reference", () => {
  const payment = { amount: "500", method: "cash", paidOn: "2027-01-01" };
  expect(paymentForm.safeParse(payment).success).toBe(true);
  expect(paymentForm.safeParse({ ...payment, method: "upi" }).success).toBe(false);
  expect(paymentForm.safeParse({ ...payment, method: "upi", reference: "412345" }).success).toBe(true);
});
