import type { Metadata } from "next";
import { and, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect, RowForm } from "@/components/action-form";
import { PrintButton } from "@/components/print-button";
import { SalaryLines } from "@/components/salary-lines";
import { ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, salaries } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { formatMinutes } from "@/lib/attendance";
import { logoPath } from "@/lib/logo";
import { formatMoney, methodLabels, moneyInput, staffMethods } from "@/lib/money";
import { roleLabels } from "@/lib/roles";
import { basisLabel, formatMonth, toLineRow } from "@/lib/salaries";
import { formatDay, today } from "@/lib/teaching";
import { cancelSalary, paySalary, refreshSalary, removeDraft, saveLines } from "../actions";

export const metadata: Metadata = { title: "Salary" };

type Salary = typeof salaries.$inferSelect;

export default async function SalaryPage({ params }: PageProps<"/i/[slug]/salaries/[salaryId]">) {
  const { slug, salaryId } = await params;
  const { user, institute, isOwner, canIn, ownIds } = await requireStaff(slug);
  requireId(salaryId);
  // The database shows a salary only to its own person, once it is paid, and to the people who may pay it.
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ salary: salaries, branch: branches })
      .from(salaries)
      .innerJoin(branches, eq(branches.id, salaries.branchId))
      .where(and(eq(salaries.id, salaryId), eq(salaries.instituteId, institute.id)));
    if (!found) return null;
    if (found.salary.status !== "draft") return { ...found, facts: null };
    const { rows } = await tx.execute<{ days: number; minutes: number; classes: number; is_old: boolean }>(sql`select * from get_salary_facts(${salaryId})`);
    return { ...found, facts: rows[0] };
  });
  if (!data) notFound();
  const { salary, branch, facts: work } = data;
  const canPay = isOwner || (!salary.ownerOnly && canIn("salaries", salary.branchId) && !ownIds.includes(salary.membershipId));

  if (work) {
    return (
      <>
        <PageTitle title={`${salary.name}, ${formatMonth(salary.month)}`}>
          <ButtonLink href={`/i/${slug}/salaries?month=${salary.month}`} variant="secondary">All salaries</ButtonLink>
        </PageTitle>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="mb-1 text-lg font-bold">Check the salary</h2>
            <p className="mb-4 text-sm text-stone-600">
              In this month: {work.days === 1 ? "1 day" : `${work.days} days`} and {formatMinutes(work.minutes)} at work,{" "}
              {work.classes === 1 ? "1 class" : `${work.classes} classes`} taken. Only approved times and finished classes count.
            </p>
            {work.is_old && (
              <div className="mb-4 space-y-3">
                <Notice tone="info">Something has changed since this was worked out, such as times, leave, fees or the pay.</Notice>
                <ActionForm action={refreshSalary.bind(null, slug, salary.id)} submit="Work it out again" />
              </div>
            )}
            <ActionForm action={saveLines.bind(null, slug, salary.id)} submit="Save changes" variant="secondary">
              <SalaryLines key={JSON.stringify(salary.basis)} basis={salary.basis.map((item) => ({ label: basisLabel(item), amount: item.amount }))} lines={salary.lines.map(toLineRow)} />
            </ActionForm>
          </Card>
          <div className="space-y-6">
            <Split salary={salary} />
            {/* The key starts a new form when the amount changes, so that nobody pays an old one. */}
            <Card key={salary.netPaise}>
              <h2 className="mb-1 text-lg font-bold">Pay {formatMoney(salary.netPaise)}</h2>
              <p className="mb-4 text-sm text-stone-600">Hand over or transfer the money yourself, then record it here. {salary.name} can open the slip right after.</p>
              <ActionForm action={paySalary.bind(null, slug, salary.id, salary.netPaise)} submit="Mark as paid">
                <FormField
                  label="Pay now (₹)" name="now" inputMode="decimal" required defaultValue={moneyInput(salary.netPaise)}
                  hint="Enter less to pay a part. The rest is added to the next salary"
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormSelect label="Paid by" name="method" required defaultValue="bank_transfer">
                    {staffMethods.map((method) => <option key={method} value={method}>{methodLabels[method]}</option>)}
                  </FormSelect>
                  <FormField label="Paid on" name="paidOn" type="date" required max={today(institute.timezone).date} defaultValue={today(institute.timezone).date} />
                </div>
                <FormField label="Reference or cheque number" name="reference" maxLength={100} hint="Not needed for cash" />
              </ActionForm>
            </Card>
            <RowForm action={removeDraft.bind(null, slug, salary.id)} submit="Do not pay this month" label={`Remove the unpaid salary of ${salary.name}`} />
          </div>
        </div>
      </>
    );
  }

  const facts: [string, string][] = [
    ["Paid to", salary.name],
    ["Role", roleLabels[salary.role]],
    ["Paid on", formatDay(salary.paidOn!)],
    ["Paid by", methodLabels[salary.method!] + (salary.reference ? `, ${salary.reference}` : "")],
  ];
  const isCancelled = salary.status === "cancelled";
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {isCancelled && <Notice tone="error">This slip was cancelled. Reason: {salary.cancelReason}</Notice>}
      <Card className="sm:p-8 print:border-0">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element -- it is already small, and comes from the database */}
            {institute.logoAt && <img src={logoPath(institute)!} alt="" className="mb-2 size-16 object-contain" />}
            <p className="text-xl font-semibold">{institute.name}</p>
            <p>{branch.name}</p>
            {branch.address && <p className="text-sm whitespace-pre-line text-stone-600">{branch.address}</p>}
            {branch.phone && <p className="text-sm text-stone-600">{branch.phone}</p>}
          </div>
          <div className="sm:text-right">
            <h1 className="font-semibold">Salary slip</h1>
            <p>{formatMonth(salary.month)}</p>
            <p className="tabular-nums">{salary.slipNo}</p>
          </div>
        </div>
        <dl className="grid gap-4 py-6 sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <table className="w-full border-t border-stone-200 tabular-nums">
          <tbody>
            {[
              ...salary.basis.map((item) => ({ label: basisLabel(item), amount: item.amount })),
              ...salary.lines,
              ...(salary.laterPaise > 0 ? [{ label: "Left for the next salary", amount: -salary.laterPaise }] : []),
            ].map((line, index) => (
              <tr key={index} className="border-b border-stone-200">
                <th scope="row" className="py-2.5 text-left font-normal">{line.label}</th>
                <td className="py-2.5 text-right">{formatMoney(line.amount)}</td>
              </tr>
            ))}
            <tr className={`text-xl font-bold ${isCancelled ? "text-stone-500 line-through" : ""}`}>
              <th scope="row" className="pt-4 text-left">Paid</th>
              <td className="pt-4 text-right">{formatMoney(salary.netPaise)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-6 text-sm text-stone-600">Recorded by {salary.paidByName}</p>
      </Card>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <PrintButton>Print or save as PDF</PrintButton>
        <ButtonLink href={`/i/${slug}/salaries${canPay ? `?month=${salary.month}` : ""}`} variant="secondary">All salaries</ButtonLink>
      </div>
      {canPay && (
        <div className="space-y-6 print:hidden">
          <Split salary={salary} />
          {!isCancelled && (
            <Card>
              <details className="-my-2.5">
                <summary className="cursor-pointer py-2.5 font-semibold">Cancel this slip</summary>
                <p className="mt-2 mb-4 text-stone-700">
                  A slip cannot be changed. If it is wrong, cancel it, prepare the month again and pay the right amount. This cannot be undone.
                </p>
                <ActionForm action={cancelSalary.bind(null, slug, salary.id)} submit="Cancel slip">
                  <FormField label="Reason" name="reason" required maxLength={200} />
                </ActionForm>
              </details>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Split({ salary }: { salary: Salary }) {
  if (salary.shares.length < 2) return null;
  return (
    <Card>
      <h2 className="mb-2 text-lg font-bold">Shared between branches</h2>
      <ul className="divide-y divide-stone-200">
        {salary.shares.map((share) => (
          <li key={share.branch_id} className="flex justify-between gap-4 py-2">
            <span>{share.branch}, {share.percent}%</span>
            <span className="font-medium tabular-nums">{formatMoney(share.amount)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
