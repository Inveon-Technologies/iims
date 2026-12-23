import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { asc, desc, eq, gt, and } from "drizzle-orm";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { advanceBalances, staffAdvances, staffPay } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { formatMoney, methodLabels, staffMethods } from "@/lib/money";
import { formatDay, today } from "@/lib/teaching";
import { cancelAdvance, giveAdvance } from "../actions";
import { SalaryTabs } from "../tabs";

export const metadata: Metadata = { title: "Advances" };

export default async function AdvancesPage({ params }: PageProps<"/i/[slug]/salaries/advances">) {
  const { slug } = await params;
  const { user, institute, isOwner, ownIds } = await requireArea(slug, "salaries");
  const { date } = today(institute.timezone);
  const { people, open, list } = await asUser(user.id, async (tx) => ({
    people: await tx.select({ id: staffPay.membershipId, name: staffPay.name }).from(staffPay).where(eq(staffPay.instituteId, institute.id)).orderBy(asc(staffPay.name)),
    open: await tx.select().from(advanceBalances).where(and(eq(advanceBalances.instituteId, institute.id), gt(advanceBalances.openPaise, 0))).orderBy(asc(advanceBalances.name)),
    list: await tx.select().from(staffAdvances).where(eq(staffAdvances.instituteId, institute.id)).orderBy(desc(staffAdvances.givenOn), desc(staffAdvances.createdAt)).limit(100),
  }));
  // Nobody gives an advance to themselves, except the owner.
  const choices = people.filter((person) => isOwner || !ownIds.includes(person.id));

  return (
    <>
      <PageTitle title="Salaries" />
      <SalaryTabs slug={slug} current="advances" />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-1 text-lg font-bold">Give an advance</h2>
          <p className="mb-4 text-stone-700">Hand over the money yourself, then record it here. The next salaries take it back by themselves.</p>
          {choices.length === 0 ? (
            <ButtonLink href={`/i/${slug}/salaries/pay`}>Enter the pay first</ButtonLink>
          ) : (
            <ActionForm action={giveAdvance.bind(null, slug, randomUUID())} submit="Record advance">
              <FormSelect label="Person" name="membershipId" required>
                {choices.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </FormSelect>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Amount (₹)" name="amount" inputMode="decimal" required />
                <FormField label="Take back each month (₹)" name="monthly" inputMode="decimal" hint="Leave empty to take it from the next salary at once" />
                <FormSelect label="Paid by" name="method" defaultValue="bank_transfer">
                  {staffMethods.map((method) => <option key={method} value={method}>{methodLabels[method]}</option>)}
                </FormSelect>
                <FormField label="Given on" name="givenOn" type="date" required max={date} defaultValue={date} />
                <FormField label="Reference" name="reference" maxLength={100} hint="Not needed for cash" />
                <FormField label="Note" name="note" maxLength={200} />
              </div>
            </ActionForm>
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <h2 className="text-lg font-bold">Still to take back</h2>
            {open.length === 0 && <p className="mt-2 text-stone-600">Nothing is open.</p>}
            <ul className="divide-y divide-stone-200">
              {open.map((person) => (
                <li key={person.membershipId} className="flex justify-between gap-4 py-3">
                  <span className="font-medium">{person.name}</span>
                  <span className="tabular-nums">{formatMoney(person.openPaise)} of {formatMoney(person.givenPaise)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="text-lg font-bold">All advances</h2>
            {list.length === 0 && <p className="mt-2 text-stone-600">No advances yet.</p>}
            <ul className="divide-y divide-stone-200">
              {list.map((advance) => (
                <li key={advance.id} className="py-3">
                  <p className="flex flex-wrap justify-between gap-2">
                    <span><span className="font-medium">{advance.name}</span> {advance.cancelledAt && <Badge muted>Cancelled</Badge>}</span>
                    <span className={`tabular-nums ${advance.cancelledAt ? "text-stone-500 line-through" : ""}`}>{formatMoney(advance.amountPaise)}</span>
                  </p>
                  <p className="text-sm break-words text-stone-600">
                    {formatDay(advance.givenOn)}, {methodLabels[advance.method]}{advance.reference && `, ${advance.reference}`}
                    {advance.monthlyPaise && `. ${formatMoney(advance.monthlyPaise)} a month`}{advance.note && `. ${advance.note}`}
                    {advance.cancelReason && `. Cancelled: ${advance.cancelReason}`}
                  </p>
                  {!advance.cancelledAt && (isOwner || !ownIds.includes(advance.membershipId)) && (
                    <details>
                      <summary className="cursor-pointer py-2 text-sm text-teal-800 underline">Cancel this advance</summary>
                      <ActionForm action={cancelAdvance.bind(null, slug, advance.id)} submit="Cancel advance" variant="secondary">
                        <FormField label="Reason" name="reason" required maxLength={200} />
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
