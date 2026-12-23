import type { Metadata } from "next";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import Link from "next/link";
import { z } from "zod";
import { contains, PAGE_SIZE, Pages, readPage, readText, Search } from "@/components/list-tools";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, payments } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { formatMoney, methodLabels } from "@/lib/money";
import { formatDay } from "@/lib/teaching";
import { FeeTabs } from "../tabs";

export const metadata: Metadata = { title: "Receipts" };

export default async function ReceiptsPage({ params, searchParams }: PageProps<"/i/[slug]/fees/receipts">) {
  const { slug } = await params;
  const { user, institute } = await requireArea(slug, "fees");
  const query = await searchParams;
  const search = readText(query.q);
  const day = z.iso.date().safeParse(query.day).data;
  const branch = z.uuid().safeParse(query.branch).data;
  const page = readPage(query.page);
  const rows = await asUser(user.id, (tx) =>
    tx
      .select({ receipt: payments, branch: branches.name })
      .from(payments)
      .innerJoin(branches, eq(branches.id, payments.branchId))
      .where(
        and(
          eq(payments.instituteId, institute.id),
          day ? eq(payments.paidOn, day) : undefined,
          branch ? eq(payments.branchId, branch) : undefined,
          search
            ? or(
                ilike(payments.studentName, contains(search)),
                ilike(payments.receiptNo, contains(search)),
                ilike(payments.reference, contains(search)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(payments.createdAt))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  );
  const keep = { ...(day && { day }), ...(branch && { branch }) };

  return (
    <>
      <PageTitle title="Fees" />
      <FeeTabs slug={slug} current="receipts" />
      <Search label="Search by name, receipt or reference" value={search} keep={keep} />
      {day && (
        <p className="mb-3">
          Paid on {formatDay(day)}{branch && rows[0] ? ` at ${rows[0].branch}` : ""}.{" "}
          <Link href={`/i/${slug}/fees/receipts`} className="underline">Show all days</Link>
        </p>
      )}
      <Card>
        {rows.length === 0 && <p>No receipts here.</p>}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map(({ receipt, branch }) => (
            <li key={receipt.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <Link href={`/i/${slug}/fees/receipts/${receipt.id}`} className="font-medium underline">{receipt.receiptNo}</Link>{" "}
                {receipt.cancelledAt && <Badge muted>Cancelled</Badge>}
                <p className="text-sm text-stone-600">
                  {receipt.studentName}. {formatDay(receipt.paidOn)}, {methodLabels[receipt.method]}, {branch}
                </p>
              </div>
              <span className={`tabular-nums ${receipt.cancelledAt ? "text-stone-500 line-through" : "font-medium"}`}>
                {formatMoney(receipt.amountPaise)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={{ ...keep, ...(search && { q: search }) }} />
    </>
  );
}
