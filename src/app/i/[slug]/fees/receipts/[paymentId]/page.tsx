import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField } from "@/components/action-form";
import { PrintButton } from "@/components/print-button";
import { Card, Notice } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, branches, payments } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { formatMoney, methodLabels } from "@/lib/money";
import { formatDay } from "@/lib/teaching";
import { cancelReceipt } from "../../actions";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: PageProps<"/i/[slug]/fees/receipts/[paymentId]">) {
  const { slug, paymentId } = await params;
  const { user, institute, canManageBranch } = await requireInstitute(slug);
  requireId(paymentId);
  // The database shows a receipt only to its student and to the people who manage the branch.
  const [found] = await asUser(user.id, (tx) =>
    tx
      .select({ receipt: payments, branch: branches, admissionNo: admissions.admissionNo })
      .from(payments)
      .innerJoin(branches, eq(branches.id, payments.branchId))
      .innerJoin(admissions, eq(admissions.id, payments.admissionId))
      .where(and(eq(payments.id, paymentId), eq(payments.instituteId, institute.id))),
  );
  if (!found) notFound();
  const { receipt, branch, admissionNo } = found;
  const canManage = canManageBranch(branch.id);

  const facts: [string, string][] = [
    ["Received from", `${receipt.studentName} (${admissionNo})`],
    ["Course", receipt.courseName],
    ["Paid on", formatDay(receipt.paidOn)],
    ["Paid by", methodLabels[receipt.method] + (receipt.reference ? `, ${receipt.reference}` : "")],
    ["Balance after this payment", formatMoney(receipt.balancePaise)],
    ["Received by", receipt.receivedByName],
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {receipt.cancelledAt && <Notice tone="error">This receipt was cancelled. Reason: {receipt.cancelReason}</Notice>}
      <Card className="sm:p-8 print:border-0">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <p className="text-xl font-semibold">{institute.name}</p>
            <p>{branch.name}</p>
            {branch.address && <p className="text-sm whitespace-pre-line text-stone-600">{branch.address}</p>}
            {branch.phone && <p className="text-sm text-stone-600">{branch.phone}</p>}
          </div>
          <div className="sm:text-right">
            <h1 className="font-semibold">Fee receipt</h1>
            <p className="tabular-nums">{receipt.receiptNo}</p>
          </div>
        </div>
        <p className={`py-6 text-3xl font-semibold tabular-nums ${receipt.cancelledAt ? "text-stone-500 line-through" : ""}`}>
          {formatMoney(receipt.amountPaise)}
        </p>
        <dl className="grid gap-4 sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <div className="flex flex-wrap items-center gap-5 print:hidden">
        <PrintButton>Print or save as PDF</PrintButton>
        <Link
          href={canManage ? `/i/${slug}/admissions/${receipt.admissionId}/fees` : `/i/${slug}/fees`}
          className="inline-flex min-h-11 items-center text-teal-800 underline"
        >
          {canManage ? "All fees of this student" : "My fees"}
        </Link>
      </div>
      {canManage && !receipt.cancelledAt && (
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
