import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { and, asc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField } from "@/components/action-form";
import { Document } from "@/components/document";
import { PrintButton } from "@/components/print-button";
import { RefundFields } from "@/components/refund-fields";
import { Card, Notice } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, branches, onlinePayments, payments, paymentSettings, refunds } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { logoPath } from "@/lib/logo";
import { formatMoney, methodLabels } from "@/lib/money";
import { states, taxLines } from "@/lib/tax";
import { formatDay, today } from "@/lib/teaching";
import { cancelReceipt, giveRefund } from "../../actions";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: PageProps<"/i/[slug]/fees/receipts/[paymentId]">) {
  const { slug, paymentId } = await params;
  const { user, institute, canIn } = await requireInstitute(slug);
  requireId(paymentId);
  // The database shows a receipt only to its student and to the people who manage the branch.
  const { found, given } = await asUser(user.id, async (tx) => ({
    given: await tx.select().from(refunds).where(and(eq(refunds.paymentId, paymentId), isNull(refunds.cancelledAt))).orderBy(asc(refunds.number)),
    found: (await tx
      .select({ receipt: payments, branch: branches, admissionNo: admissions.admissionNo, sendKey: paymentSettings.keyId })
      .from(payments)
      .innerJoin(branches, eq(branches.id, payments.branchId))
      .innerJoin(admissions, eq(admissions.id, payments.admissionId))
      // Only there when the same account can send the money back.
      .leftJoin(onlinePayments, eq(onlinePayments.id, payments.id))
      .leftJoin(paymentSettings, and(eq(paymentSettings.instituteId, payments.instituteId), eq(paymentSettings.keyId, onlinePayments.keyId)))
      .where(and(eq(payments.id, paymentId), eq(payments.instituteId, institute.id))))[0],
  }));
  if (!found) notFound();
  const { receipt, branch, admissionNo, sendKey } = found;
  const left = receipt.amountPaise - given.reduce((sum, refund) => sum + refund.amountPaise, 0);
  const canManage = canIn("fees", branch.id);

  const facts: [string, string][] = [
    ["Received from", `${receipt.studentName} (${admissionNo})`],
    ["Course", receipt.courseName],
    ["Paid on", formatDay(receipt.paidOn)],
    ["Paid by", methodLabels[receipt.method] + (receipt.reference ? `, ${receipt.reference}` : "")],
    ["Balance after this payment", formatMoney(receipt.balancePaise)],
    ["Received by", receipt.receivedByName],
    ...(receipt.gstin
      ? ([
          ["GST number", receipt.gstin],
          ["Service code (SAC)", receipt.sac],
          ["Place of supply", `${states[receipt.placeOfSupply!]} (${receipt.placeOfSupply})`],
        ] as [string, string][])
      : []),
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {receipt.cancelledAt && <Notice tone="error">This receipt was cancelled. Reason: {receipt.cancelReason}</Notice>}
      <Document
        kind={receipt.gstin ? "Tax invoice and receipt" : "Fee receipt"} number={receipt.receiptNo} logo={logoPath(institute)}
        from={receipt.legalName ?? institute.name}
        lines={[receipt.legalName && receipt.legalName !== institute.name ? institute.name : null, branch.name, branch.address, branch.phone]}
        amount={receipt.amountPaise} cancelled={receipt.cancelledAt !== null} facts={facts} tax={taxLines(receipt)}
      />
      {given.length > 0 && (
        <Card>
          <h2 className="font-semibold">Money given back from this payment</h2>
          <ul className="divide-y divide-stone-200">
            {given.map((refund) => (
              <li key={refund.id} className="flex justify-between gap-4 py-2">
                <Link href={`/i/${slug}/fees/refunds/${refund.id}`} className="underline">{refund.refundNo}, {formatDay(refund.refundedOn)}</Link>
                <span className="tabular-nums">{formatMoney(refund.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-5 print:hidden">
        <PrintButton>Print or save as PDF</PrintButton>
        <Link
          href={canManage ? `/i/${slug}/admissions/${receipt.admissionId}/fees` : `/i/${slug}/fees`}
          className="inline-flex min-h-11 items-center text-teal-800 underline"
        >
          {canManage ? "All fees of this student" : "My fees"}
        </Link>
      </div>
      {canManage && !receipt.cancelledAt && left > 0 && (
        <Card className="print:hidden">
          <details className="-my-2.5">
            <summary className="cursor-pointer py-2.5 font-semibold">Give money back</summary>
            <p className="mt-2 mb-4 text-stone-700">This makes a refund with its own number. The receipt stays as it is.</p>
            {sendKey?.startsWith("rzp_test_") && <p className="mb-4 text-stone-700">Test keys are in use, so no real money moves.</p>}
            <ActionForm action={giveRefund.bind(null, slug, receipt.id, randomUUID())} submit="Give money back">
              <RefundFields left={left} today={today(institute.timezone).date} canSend={Boolean(sendKey)} />
            </ActionForm>
          </details>
        </Card>
      )}
      {canManage && !receipt.cancelledAt && given.length === 0 && (
        <Card className="print:hidden">
          <details className="-my-2.5">
            <summary className="cursor-pointer py-2.5 font-semibold">Cancel this receipt</summary>
            <p className="mt-2 mb-4 text-stone-700">
              A receipt cannot be changed. If it is wrong, cancel it and record the payment again. This cannot be undone.
            </p>
            <ActionForm action={cancelReceipt.bind(null, slug, receipt.id)} submit="Cancel receipt">
              <FormField label="Reason" name="reason" required maxLength={200} />
            </ActionForm>
          </details>
        </Card>
      )}
    </div>
  );
}
