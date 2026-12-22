import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { FeePlanFields } from "@/components/fee-plan-fields";
import { FeeSummary } from "@/components/fee-summary";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, courses } from "@/db/schema";
import { requireId, requireManager } from "@/lib/access";
import { loadFees } from "@/lib/fees";
import { methodLabels, moneyInput } from "@/lib/money";
import { today } from "@/lib/teaching";
import { recordPayment, saveFeePlan } from "../../../fees/actions";

export const metadata: Metadata = { title: "Fees" };

export default async function StudentFeesPage({ params }: PageProps<"/i/[slug]/admissions/[admissionId]/fees">) {
  const { slug, admissionId } = await params;
  const { user, institute } = await requireManager(slug);
  requireId(admissionId);
  const { found, fees } = await asUser(user.id, async (tx) => ({
    found: (
      await tx
        .select({ name: admissions.name, admissionNo: admissions.admissionNo, admittedOn: admissions.admittedOn, course: courses.name })
        .from(admissions)
        .innerJoin(courses, eq(courses.id, admissions.courseId))
        .where(and(eq(admissions.id, admissionId), eq(admissions.instituteId, institute.id)))
    )[0],
    fees: await loadFees(tx, admissionId),
  }));
  if (!found) notFound();
  const { date } = today(institute.timezone);
  const next = fees?.instalments.find((item) => item.paidPaise < item.amountPaise);

  const planForm = (
    <ActionForm action={saveFeePlan.bind(null, slug, admissionId)} submit="Save fees">
      <FeePlanFields plan={fees?.plan} firstDay={found.admittedOn} />
    </ActionForm>
  );

  return (
    <>
      <PageTitle title={`Fees of ${found.name}`} />
      <p className="-mt-4 mb-6 text-stone-600">
        <Link href={`/i/${slug}/admissions/${admissionId}`} className="underline">{found.admissionNo}</Link>, {found.course}
      </p>
      {!fees ? (
        <Card className="max-w-2xl">
          <h2 className="mb-4 font-semibold">Set the fees</h2>
          {planForm}
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <FeeSummary slug={slug} fees={fees} today={date} />
          <div className="space-y-6">
            {next && (
              <Card>
                <h2 className="mb-4 font-semibold">Record a payment</h2>
                <ActionForm action={recordPayment.bind(null, slug, admissionId, randomUUID())} submit="Record and make receipt">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      label="Amount (₹)"
                      name="amount"
                      inputMode="decimal"
                      required
                      defaultValue={moneyInput(next.amountPaise - next.paidPaise)}
                    />
                    <FormField label="Paid on" name="paidOn" type="date" required max={date} defaultValue={date} />
                    <FormSelect label="Paid by" name="method" defaultValue="cash">
                      {Object.entries(methodLabels).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </FormSelect>
                    <FormField label="Reference" name="reference" maxLength={100} hint="UPI, card or bank reference, or cheque number" />
                  </div>
                </ActionForm>
              </Card>
            )}
            <Card>
              <details>
                <summary className="cursor-pointer py-2.5 font-semibold">Change the fees</summary>
                <div className="mt-4">{planForm}</div>
              </details>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
