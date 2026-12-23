import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { FeePlanFields } from "@/components/fee-plan-fields";
import { FeeSummary } from "@/components/fee-summary";
import { PayOnline } from "@/components/pay-online";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, courses, paymentSettings, taxSettings } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { loadFees } from "@/lib/fees";
import { methodLabels, moneyInput, staffMethods } from "@/lib/money";
import { today } from "@/lib/teaching";
import { makePaymentLink } from "../../../fees/online";
import { recordPayment, saveFeePlan } from "../../../fees/actions";

export const metadata: Metadata = { title: "Fees" };

export default async function StudentFeesPage({ params }: PageProps<"/i/[slug]/admissions/[admissionId]/fees">) {
  const { slug, admissionId } = await params;
  const { user, institute, can } = await requireArea(slug, "fees");
  requireId(admissionId);
  const { found, fees, keyId, withTax } = await asUser(user.id, async (tx) => ({
    found: (
      await tx
        .select({ name: admissions.name, admissionNo: admissions.admissionNo, admittedOn: admissions.admittedOn, course: courses.name })
        .from(admissions)
        .innerJoin(courses, eq(courses.id, admissions.courseId))
        .where(and(eq(admissions.id, admissionId), eq(admissions.instituteId, institute.id)))
    )[0],
    fees: await loadFees(tx, admissionId),
    withTax: (await tx.select({ isOn: taxSettings.isOn }).from(taxSettings).where(eq(taxSettings.instituteId, institute.id)))[0]?.isOn,
    keyId: (
      await tx.select({ keyId: paymentSettings.keyId }).from(paymentSettings).where(eq(paymentSettings.instituteId, institute.id))
    )[0]?.keyId,
  }));
  if (!found) notFound();
  const { date } = today(institute.timezone);
  const next = fees?.instalments.find((item) => item.paidPaise < item.amountPaise);

  const planForm = (
    <ActionForm action={saveFeePlan.bind(null, slug, admissionId)} submit="Save fees">
      <FeePlanFields plan={fees?.plan} firstDay={found.admittedOn} withTax={withTax} />
    </ActionForm>
  );

  return (
    <>
      <PageTitle title={`Fees of ${found.name}`} />
      <p className="-mt-4 mb-6 text-stone-600">
        {can("admissions") ? <Link href={`/i/${slug}/admissions/${admissionId}`} className="underline">{found.admissionNo}</Link> : found.admissionNo}, {found.course}
      </p>
      {!fees ? (
        <Card className="max-w-2xl">
          <h2 className="mb-4 text-lg font-bold">Set the fees</h2>
          {planForm}
        </Card>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <FeeSummary slug={slug} fees={fees} today={date} />
          <div className="space-y-6">
            {next && (
              <Card>
                <h2 className="mb-4 text-lg font-bold">Record a payment</h2>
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
                      {staffMethods.map((method) => (
                        <option key={method} value={method}>{methodLabels[method]}</option>
                      ))}
                    </FormSelect>
                    <FormField label="Reference" name="reference" maxLength={100} hint="UPI, card or bank reference, or cheque number" />
                  </div>
                </ActionForm>
              </Card>
            )}
            {next && fees && keyId && (
              <Card>
                <h2 className="mb-1 text-lg font-bold">Send a payment link</h2>
                <p className="mb-4 text-stone-700">
                  {keyId.startsWith("rzp_test_")
                    ? "Test keys are in use. No real money moves, but a receipt is made. Cancel it afterwards."
                    : "The student or a parent pays online, without a login."}
                </p>
                <PayOnline fees={fees} today={date} action={makePaymentLink.bind(null, slug, admissionId)} verb="Link for" />
              </Card>
            )}
            <Card>
              <details className="-my-2.5">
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
