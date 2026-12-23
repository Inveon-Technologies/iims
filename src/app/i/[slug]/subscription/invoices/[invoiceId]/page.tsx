import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Document } from "@/components/document";
import { PrintButton } from "@/components/print-button";
import { ButtonLink } from "@/components/ui";
import { asUser } from "@/db";
import { subscriptionInvoices } from "@/db/schema";
import { requireId, requireOwner } from "@/lib/access";
import { formatDay } from "@/lib/dates";
import { states, taxLines } from "@/lib/tax";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: PageProps<"/i/[slug]/subscription/invoices/[invoiceId]">) {
  const { slug, invoiceId } = await params;
  const { user, institute } = await requireOwner(slug);
  requireId(invoiceId);
  const [invoice] = await asUser(user.id, (tx) =>
    tx.select().from(subscriptionInvoices).where(and(eq(subscriptionInvoices.id, invoiceId), eq(subscriptionInvoices.instituteId, institute.id))),
  );
  if (!invoice) notFound();
  const { seller, buyer } = invoice;
  const place = (buyer.gstin ?? seller.gstin)?.slice(0, 2);
  const facts: [string, string][] = [
    ["For", [buyer.name, buyer.address].filter(Boolean).join("\n")],
    ["Date", formatDay(invoice.invoicedOn)],
    ["Service", invoice.description],
    ...(buyer.gstin ? [["GST number of the buyer", buyer.gstin] as [string, string]] : []),
    ...(seller.gstin
      ? ([["Service code (SAC)", seller.sac], ["Place of supply", `${states[place!]} (${place})`]] as [string, string][])
      : []),
  ];
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Document
        kind={seller.gstin ? "Tax invoice" : "Invoice"} number={invoice.invoiceNo} from={seller.name}
        lines={[seller.address, seller.gstin && `GST number ${seller.gstin}`]} amount={invoice.amountPaise} facts={facts} tax={taxLines(invoice)}
      />
      <div className="flex flex-wrap gap-3 print:hidden">
        <PrintButton>Print or save as PDF</PrintButton>
        <ButtonLink href={`/i/${slug}/subscription`} variant="secondary">Subscription</ButtonLink>
      </div>
    </div>
  );
}
