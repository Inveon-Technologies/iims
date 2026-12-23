import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect } from "@/components/action-form";
import { Document } from "@/components/document";
import { PrintButton } from "@/components/print-button";
import { Card, Notice } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, branches, payments, refunds } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { logoPath } from "@/lib/logo";
import { methodLabels, refundLabels, staffMethods } from "@/lib/money";
import { taxLines } from "@/lib/tax";
import { formatDay } from "@/lib/teaching";
import { cancelRefund, retryRefund, sortRefund } from "../../actions";

export const metadata: Metadata = { title: "Refund" };

export default async function RefundPage({ params }: PageProps<"/i/[slug]/fees/refunds/[refundId]">) {
  const { slug, refundId } = await params;
  const { user, institute, canIn } = await requireInstitute(slug);
  requireId(refundId);
  // The database shows a refund only to its student and to the people who look after the fees of the branch.
  const [found] = await asUser(user.id, (tx) =>
    tx
      .select({ refund: refunds, branch: branches, admissionNo: admissions.admissionNo, receipt: payments })
      .from(refunds)
      .innerJoin(branches, eq(branches.id, refunds.branchId))
      .innerJoin(admissions, eq(admissions.id, refunds.admissionId))
      .leftJoin(payments, eq(payments.id, refunds.paymentId))
      .where(and(eq(refunds.id, refundId), eq(refunds.instituteId, institute.id))),
  );
  if (!found) notFound();
  const { refund, branch, admissionNo, receipt } = found;
  const canManage = canIn("fees", branch.id);
  const isOpen = !refund.cancelledAt && refund.status !== "done";
  const canCancel = refund.paymentId && !refund.cancelledAt && (refund.status === "failed" || (refund.status === "done" && refund.method !== "online"));
  const reference = refund.reference ?? refund.providerId;

  const facts: [string, string][] = [
    ["Given back to", `${refund.studentName} (${admissionNo})`],
    ["Date", formatDay(refund.refundedOn)],
    ["Given back by", methodLabels[refund.method] + (reference ? `, ${reference}` : "")],
    ["For receipt", receipt ? `${receipt.receiptNo} of ${formatDay(receipt.paidOn)}` : "A payment without a receipt"],
    ["Reason", refund.reason],
    ["Recorded by", refund.madeByName],
    ...(receipt?.gstin ? [["GST number", receipt.gstin] as [string, string]] : []),
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {refund.cancelledAt && <Notice tone="error">This refund was cancelled. Reason: {refund.cancelReason}</Notice>}
      {isOpen && (
        <Notice tone={refund.status === "failed" ? "error" : "info"}>
          {refund.status === "failed"
            ? canManage ? `${refundLabels.failed}. ${refund.problem}` : "This refund is still being worked on."
            : "The money is on its way. It can take 5 to 7 working days to reach the account."}
        </Notice>
      )}
      <Document
        kind={receipt?.gstin ? "Credit note" : "Refund"} number={refund.refundNo} logo={logoPath(institute)}
        from={receipt?.legalName ?? institute.name} lines={[receipt?.legalName !== institute.name && receipt?.legalName ? institute.name : null, branch.name, branch.address, branch.phone]}
        amount={refund.amountPaise} cancelled={refund.cancelledAt !== null} facts={facts} tax={taxLines(refund)}
      />
      <div className="flex flex-wrap items-center gap-5 print:hidden">
        <PrintButton>Print or save as PDF</PrintButton>
        <Link href={canManage ? `/i/${slug}/admissions/${refund.admissionId}/fees` : `/i/${slug}/fees`} className="inline-flex min-h-11 items-center text-teal-800 underline">
          {canManage ? "All fees of this student" : "My fees"}
        </Link>
      </div>
      {canManage && refund.status === "failed" && !refund.cancelledAt && (
        <Card className="space-y-6 print:hidden">
          <div>
            <h2 className="mb-3 text-lg font-bold">Finish this refund</h2>
            <ActionForm action={retryRefund.bind(null, slug, refund.id)} submit="Send it online again" />
          </div>
          <ActionForm action={sortRefund.bind(null, slug, refund.id)} submit="I gave the money back myself" variant="secondary">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormSelect label="Given back by" name="method" defaultValue="bank_transfer">
                {staffMethods.map((method) => <option key={method} value={method}>{methodLabels[method]}</option>)}
              </FormSelect>
              <FormField label="Reference" name="reference" maxLength={100} hint="Not needed for cash" />
            </div>
          </ActionForm>
        </Card>
      )}
      {canManage && canCancel && (
        <Card className="print:hidden">
          <details className="-my-2.5">
            <summary className="cursor-pointer py-2.5 font-semibold">Cancel this refund</summary>
            <p className="mt-2 mb-4 text-stone-700">Only when the money was not given back after all. The fees go back to what they were.</p>
            <ActionForm action={cancelRefund.bind(null, slug, refund.id)} submit="Cancel refund">
              <FormField label="Why it is cancelled" name="reason" required maxLength={200} />
            </ActionForm>
          </details>
        </Card>
      )}
    </div>
  );
}
