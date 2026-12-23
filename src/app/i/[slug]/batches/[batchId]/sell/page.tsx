import type { Metadata } from "next";
import { and, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormTextArea } from "@/components/action-form";
import { Badge, Button, ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches, courses, courseSales } from "@/db/schema";
import { requireId, requireManager } from "@/lib/access";
import { env } from "@/lib/env";
import { formatMoney, moneyInput } from "@/lib/money";
import { saveSale, setSaleActive } from "./actions";

export const metadata: Metadata = { title: "Sell online" };

export default async function SellPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/sell">) {
  const { slug, batchId } = await params;
  requireId(batchId);
  const { user, institute, isOwner, adminBranchIds } = await requireManager(slug);
  const { found, online, sold } = await asUser(user.id, async (tx) => ({
    found: (
      await tx
        .select({ batch: batches, course: courses.name, sale: courseSales })
        .from(batches)
        .innerJoin(courses, eq(courses.id, batches.courseId))
        .leftJoin(courseSales, eq(courseSales.batchId, batches.id))
        .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)))
    )[0],
    online: (await tx.execute<{ online: boolean }>(sql`select takes_online_payments(${institute.id}) as online`)).rows[0].online,
    sold: (
      await tx.execute<{ people: number; total: string }>(sql`
        select count(*)::int as people, coalesce(sum(amount_paise), 0) as total from online_payments
        where batch_id = ${batchId} and purpose = 'course' and status = 'paid'`)
    ).rows[0],
  }));
  if (!found || !(isOwner || adminBranchIds.includes(found.batch.branchId))) notFound();
  const { batch, course, sale } = found;
  const link = sale && `${env().APP_URL}/learn/${slug}/${sale.code}`;

  return (
    <>
      <PageTitle title={`Sell ${course} online`}>
        <ButtonLink href={`/i/${slug}/batches/${batch.id}`} variant="secondary">Back to the batch</ButtonLink>
      </PageTitle>
      <div className="max-w-2xl space-y-6">
        {!online && (
          <Notice tone="info">
            Nobody can pay yet, because live Razorpay keys are not connected. {isOwner ? "Connect them under Settings, Online payment." : "The owner connects them in the settings."}
          </Notice>
        )}
        {sale && (
          <Card>
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">Public page {sale.isActive ? <Badge>On sale</Badge> : <Badge muted>Stopped</Badge>}</h2>
            <p className="mt-2 font-mono text-sm break-all select-all">{link}</p>
            <p className="mt-2 text-stone-700">
              {sold.people === 0 ? "Nobody has bought it yet." : `Bought by ${sold.people === 1 ? "1 student" : `${sold.people} students`} for ${formatMoney(Number(sold.total))}.`}
              {" "}All courses on sale are together at <span className="break-all">{env().APP_URL}/learn/{slug}</span>.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {sale.isActive && <ButtonLink href={`/learn/${slug}/${sale.code}`} variant="secondary">See the page</ButtonLink>}
              <form action={setSaleActive.bind(null, slug, sale.id, !sale.isActive)}>
                <Button variant="secondary">{sale.isActive ? "Stop the sale" : "Sell it again"}</Button>
              </form>
            </div>
          </Card>
        )}
        <Card>
          <h2 className="mb-1 text-lg font-bold">{sale ? "Price and text" : `Put ${batch.name} on sale`}</h2>
          <p className="mb-4 text-stone-700">Whoever pays joins this batch at once, with a login, an admission number and a receipt.</p>
          <ActionForm action={saveSale.bind(null, slug, batch.id)} submit={sale ? "Save" : "Start the sale"}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Price (₹)" name="price" inputMode="decimal" required defaultValue={sale ? moneyInput(sale.pricePaise) : ""} hint="What the student pays, with GST" />
              <FormField label="Places in the batch" name="places" inputMode="numeric" defaultValue={sale?.places ?? ""} hint="Leave empty for no limit" />
            </div>
            <FormTextArea label="Text on the page" name="details" rows={6} maxLength={3000} defaultValue={sale?.details ?? ""} hint="Without it, the page shows the description of the course." />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
