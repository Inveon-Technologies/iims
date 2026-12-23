import type { Metadata } from "next";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import Link from "next/link";
import { contains, PAGE_SIZE, Pages, readPage, readText, Search } from "@/components/list-tools";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, refunds } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { formatMoney, methodLabels, refundLabels } from "@/lib/money";
import { formatDay } from "@/lib/teaching";
import { FeeTabs } from "../tabs";

export const metadata: Metadata = { title: "Refunds" };

export default async function RefundsPage({ params, searchParams }: PageProps<"/i/[slug]/fees/refunds">) {
  const { slug } = await params;
  const { user, institute } = await requireArea(slug, "fees");
  const query = await searchParams;
  const search = readText(query.q);
  const page = readPage(query.page);
  const rows = await asUser(user.id, (tx) =>
    tx
      .select({ refund: refunds, branch: branches.name })
      .from(refunds)
      .innerJoin(branches, eq(branches.id, refunds.branchId))
      .where(
        and(
          eq(refunds.instituteId, institute.id),
          search ? or(ilike(refunds.studentName, contains(search)), ilike(refunds.refundNo, contains(search))) : undefined,
        ),
      )
      .orderBy(desc(refunds.createdAt))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  );
  return (
    <>
      <PageTitle title="Fees" />
      <FeeTabs slug={slug} current="refunds" />
      <Search label="Search by name or refund number" value={search} />
      <Card>
        {rows.length === 0 && <p>No refunds here. To give money back, open the receipt of the payment.</p>}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map(({ refund, branch }) => (
            <li key={refund.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <Link href={`/i/${slug}/fees/refunds/${refund.id}`} className="font-medium underline">{refund.refundNo}</Link>{" "}
                {refund.cancelledAt ? <Badge muted>Cancelled</Badge> : refund.status !== "done" && <Badge tone="alert">{refundLabels[refund.status]}</Badge>}
                <p className="text-sm text-stone-600">
                  {refund.studentName}. {formatDay(refund.refundedOn)}, {methodLabels[refund.method]}, {branch}
                </p>
              </div>
              <span className={`tabular-nums ${refund.cancelledAt ? "text-stone-500 line-through" : "font-medium"}`}>{formatMoney(refund.amountPaise)}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={search ? { q: search } : {}} />
    </>
  );
}
