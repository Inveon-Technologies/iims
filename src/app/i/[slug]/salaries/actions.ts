"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { requireId, requireArea } from "@/lib/access";
import { cancelForm, formValues, invalid, payForm, paySalaryForm, salaryLinesForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";
import { formatMonth, recentMonths } from "@/lib/salaries";
import { today } from "@/lib/teaching";

const taken: Parameters<typeof rejected>[2] = {
  shares_wrong: ["shares", "The percentages must add up to 100."],
  owner_shares: ["shares", "Only the owner can divide a salary between branches."],
  paid_elsewhere: ["monthly", "Another branch already pays this person. Change the salary there."],
  less_than_zero: ["lines", "This takes away more than the salary."],
  lines_wrong: ["lines", "Give every line a name and an amount."],
  paid_in_future: ["paidOn", "Choose today or an earlier day."],
};
const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

/** Every change goes through a function of the database, which checks the person's rights again. */
async function change(userId: string, query: SQL, values: Record<string, string> = {}): Promise<FormState | null> {
  try {
    await asUser(userId, (tx) => tx.execute(query));
    return null;
  } catch (error) {
    const state = rejected(error, values, { ...taken, salary_changed: ["salary", ""] });
    if (state.fields?.salary === undefined) return state;
    return { error: "Someone changed this salary in the meantime. Reload the page.", values };
  }
}

export async function savePay(slug: string, membershipId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireArea(slug, "salaries");
  requireId(membershipId);
  const values = formValues(form);
  const parsed = payForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { monthly, shares } = parsed.data;
  const problem = await change(user.id, sql`select set_staff_pay(${membershipId}, ${monthly}, ${JSON.stringify(shares)})`, values);
  if (problem) return problem;
  refresh(slug);
  redirect(`/i/${slug}/salaries/pay`);
}

export async function prepareSalaries(slug: string, month: string): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "salaries");
  if (!recentMonths(today(institute.timezone).date).includes(month)) return { error: "Choose one of the last 12 months." };
  const problem = await change(user.id, sql`select prepare_salaries(${institute.id}, ${month})`);
  if (problem) return problem;
  refresh(slug);
  return { success: `Salaries for ${formatMonth(month)} are ready to check.` };
}

export async function saveLines(slug: string, salaryId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireArea(slug, "salaries");
  requireId(salaryId);
  const lists = { kind: form.getAll("kind"), label: form.getAll("label"), amount: form.getAll("amount") };
  const parsed = salaryLinesForm.safeParse(lists);
  if (!parsed.success) return invalid(parsed.error, {});
  const problem = await change(user.id, sql`select change_salary(${salaryId}, ${JSON.stringify(parsed.data)})`);
  if (problem) return problem;
  refresh(slug);
  return { success: "Salary saved." };
}

export async function paySalary(slug: string, salaryId: string, net: number, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireArea(slug, "salaries");
  requireId(salaryId);
  const values = formValues(form);
  const parsed = paySalaryForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { paidOn, method, reference } = parsed.data;
  const problem = await change(user.id, sql`select pay_salary(${salaryId}, ${net}, ${paidOn}, ${method}, ${reference})`, values);
  if (problem) return problem;
  refresh(slug);
  return { success: "Salary paid." };
}

export async function cancelSalary(slug: string, salaryId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireArea(slug, "salaries");
  requireId(salaryId);
  const values = formValues(form);
  const parsed = cancelForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const problem = await change(user.id, sql`select cancel_salary(${salaryId}, ${parsed.data.reason})`, values);
  if (problem) return problem;
  refresh(slug);
  return { success: "Salary slip cancelled." };
}

export async function removeDraft(slug: string, salaryId: string): Promise<FormState> {
  const { user } = await requireArea(slug, "salaries");
  requireId(salaryId);
  const problem = await change(user.id, sql`select remove_draft_salary(${salaryId})`);
  if (problem) return problem;
  refresh(slug);
  redirect(`/i/${slug}/salaries`);
}
