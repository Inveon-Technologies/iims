import type { Metadata } from "next";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { FeeSummary } from "@/components/fee-summary";
import { PAGE_SIZE, Pages, readPage } from "@/components/list-tools";
import { PayOnline } from "@/components/pay-online";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, batches, branches, courses, onlinePayments } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { loadFees } from "@/lib/fees";
import { formatMoney } from "@/lib/money";
import { formatDay, today } from "@/lib/teaching";
import { payFees, refundExtra, sortPayment } from "./online";
import { FeeTabs, Filters } from "./tabs";

export const metadata: Metadata = { title: "Fees" };

const views = [
  { id: "now", name: "Due now" },
  { id: "week", name: "Due in the next 7 days" },
  { id: "all", name: "Any balance" },
  { id: "unset", name: "Fees not set" },
];

type Row = {
  id: string; name: string; phone: string; admission_no: string; course: string; branch: string;
  due: string; due_on: string | null; total: string; people: number;
};

export default async function FeesPage({ params, searchParams }: PageProps<"/i/[slug]/fees">) {
  const { slug } = await params;
  const access = await requireInstitute(slug);
  const { user, institute, can, canIn, roles } = access;
  const { date } = today(institute.timezone);
  if (!can("fees")) {
    if (!roles.includes("student")) notFound();
    return <OwnFees slug={slug} userId={user.id} instituteId={institute.id} date={date} />;
  }

  const query = await searchParams;
  const view = views.find((item) => item.id === query.view)?.id ?? "now";
  const page = readPage(query.page);
  const { rows, branchList, batchList, branchId, batchId, problems } = await asUser(user.id, async (tx) => {
    const branchList = (
      await tx.select({ id: branches.id, name: branches.name }).from(branches)
        .where(eq(branches.instituteId, institute.id)).orderBy(asc(branches.name))
    ).filter((branch) => canIn("fees", branch.id));
    const batchList = await tx
      .select({ id: batches.id, name: sql<string>`${courses.name} || ': ' || ${batches.name}` })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.instituteId, institute.id), inArray(batches.branchId, branchList.map((branch) => branch.id))))
      .orderBy(desc(batches.isActive), asc(courses.name), asc(batches.name));
    // Only ids from these lists are used, so a changed address cannot break the page.
    const branchId = branchList.find((branch) => branch.id === query.branch)?.id ?? "";
    const batchId = batchList.find((batch) => batch.id === query.batch)?.id ?? "";

    const filter = sql`a.institute_id = ${institute.id}
      ${branchId ? sql`and a.branch_id = ${branchId}` : sql``}
      ${batchId
        ? sql`and case when a.membership_id is null then a.batch_id = ${batchId} else
            a.course_id = (select course_id from batches where id = ${batchId})
            and a.membership_id in (select membership_id from batch_members where batch_id = ${batchId} and is_active) end`
        : sql``}`;
    const names = sql`a.id, a.name, a.phone, a.admission_no, c.name as course, b.name as branch`;
    const joins = sql`join courses c on c.id = a.course_id join branches b on b.id = a.branch_id`;
    const paging = sql`limit ${PAGE_SIZE + 1} offset ${(page - 1) * PAGE_SIZE}`;
    const due =
      view === "now" ? sql`and i.due_on <= ${date}`
      : view === "week" ? sql`and i.due_on > ${date} and i.due_on <= ${date}::date + 7`
      : sql``;
    const { rows } = await tx.execute<Row>(
      view === "unset"
        ? sql`select ${names}, 0 as due, null as due_on, 0 as total, count(*) over ()::int as people
              from admissions a ${joins}
              where ${filter} and not exists (select 1 from fee_plans f where f.admission_id = a.id)
              order by a.created_at desc ${paging}`
        : sql`select ${names}, sum(i.amount_paise - i.paid_paise) as due, min(i.due_on)::text as due_on,
                sum(sum(i.amount_paise - i.paid_paise)) over () as total, count(*) over ()::int as people
              from fee_instalments i join admissions a on a.id = i.admission_id ${joins}
              where ${filter} and i.paid_paise < i.amount_paise ${due}
              group by a.id, c.name, b.name
              order by min(i.due_on), a.name, a.id ${paging}`,
    );
    const problems = await tx
      .select({ payment: onlinePayments, name: admissions.name })
      .from(onlinePayments)
      .leftJoin(admissions, eq(admissions.id, onlinePayments.admissionId))
      .where(and(eq(onlinePayments.instituteId, institute.id), isNotNull(onlinePayments.problem), isNull(onlinePayments.sortedAt)))
      .orderBy(desc(onlinePayments.createdAt))
      .limit(PAGE_SIZE);
    return { rows, branchList, batchList, branchId, batchId, problems };
  });

  return (
    <>
      <PageTitle title="Fees" />
      <FeeTabs slug={slug} current="due" />
      {problems.length > 0 && (
        <Card className="mb-4 border-red-300">
          <h2 className="text-lg font-bold">Online payments to sort out</h2>
          <ul className="divide-y divide-stone-200">
            {problems.map(({ payment, name }) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="max-w-xl">
                  <p>
                    {payment.admissionId
                      ? <Link href={`/i/${slug}/admissions/${payment.admissionId}/fees`} className="font-medium underline">{name}</Link>
                      : <span className="font-medium">{payment.buyerName}, {payment.buyerPhone}</span>},{" "}
                    <span className="tabular-nums">{formatMoney(payment.amountPaise)}</span>
                  </p>
                  <p className="text-sm text-stone-700">
                    {payment.status === "paid" && !payment.admissionId
                      ? `This person bought a course online, but could not be added to it, because they have another role in the branch or their access is stopped. Add them yourself, or send the money back in Razorpay. Razorpay's number is ${payment.reference}.`
                      : payment.status === "paid"
                      ? `This was paid online, but the fees no longer had room for it, so there is no receipt. Send it back, or change the fees and record it. Razorpay's number is ${payment.reference}.`
                      : `We could not find out whether this was paid. Look for the link ${payment.linkId} in Razorpay. If it was paid, record the payment yourself.`}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-3">
                  {payment.status === "paid" && payment.admissionId && (
                    <ActionForm action={refundExtra.bind(null, slug, payment.id)} submit={`Send ${formatMoney(payment.amountPaise)} back`} />
                  )}
                  <ActionForm action={sortPayment.bind(null, slug, payment.id)} submit="Done" variant="secondary" />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Filters
        filters={[
          { label: "Show", name: "view", value: view, options: views },
          { label: "Branch", name: "branch", value: branchId, all: "All branches", options: branchList },
          { label: "Batch", name: "batch", value: batchId, all: "All batches", options: batchList },
        ]}
      />
      {rows.length > 0 && (
        <p className="mb-3">
          {view !== "unset" && <strong className="tabular-nums">{formatMoney(Number(rows[0].total))}</strong>}
          {view !== "unset" && " from "}
          {rows[0].people === 1 ? "1 student" : `${rows[0].people} students`}
        </p>
      )}
      <Card>
        {rows.length === 0 && <p>{view === "unset" ? "Every student here has fees set." : "Nobody has to pay here."}</p>}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
              <div>
                <Link href={`/i/${slug}/admissions/${row.id}/fees`} className="font-medium underline">{row.name}</Link>
                <p className="text-sm text-stone-600">
                  {row.admission_no}. {row.course}, {row.branch}. <a href={`tel:${row.phone}`} className="underline">{row.phone}</a>
                </p>
              </div>
              {row.due_on && (
                <div className="sm:text-right">
                  <p className="font-medium tabular-nums">{formatMoney(Number(row.due))}</p>
                  <p className="text-sm text-stone-600">
                    {row.due_on < date ? <Badge tone="alert">Overdue since {formatDay(row.due_on)}</Badge> : `Due on ${formatDay(row.due_on)}`}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={{ view, branch: branchId, batch: batchId }} />
    </>
  );
}

/** What a student sees: their own courses, instalments and receipts. */
async function OwnFees({ slug, userId, instituteId, date }: { slug: string; userId: string; instituteId: string; date: string }) {
  const { list, online } = await asUser(userId, async (tx) => {
    const own = await tx
      .select({ id: admissions.id, course: courses.name })
      .from(admissions)
      .innerJoin(courses, eq(courses.id, admissions.courseId))
      .where(eq(admissions.instituteId, instituteId))
      .orderBy(desc(admissions.admittedOn));
    const result = [];
    for (const admission of own) result.push({ ...admission, fees: await loadFees(tx, admission.id) });
    const { rows } = await tx.execute<{ online: boolean }>(sql`select takes_online_payments(${instituteId}) as online`);
    return { list: result, online: rows[0].online };
  });
  return (
    <>
      <PageTitle title="My fees" />
      {list.every(({ fees }) => !fees) && <Card>Your fees have not been added yet.</Card>}
      <div className="max-w-2xl space-y-10">
        {list.map(({ id, course, fees }) => fees && (
          <section key={id}>
            <h2 className="mb-3 text-lg font-bold">{course}</h2>
            {online && fees.balance > 0 && (
              <Card className="mb-6">
                <h3 className="mb-1 font-semibold">Pay online</h3>
                <p className="mb-4 text-stone-700">Pay by UPI, card or net banking. Your receipt appears here right after.</p>
                <PayOnline fees={fees} today={date} action={payFees.bind(null, slug, id)} verb="Pay" />
              </Card>
            )}
            <FeeSummary slug={slug} fees={fees} today={date} />
          </section>
        ))}
      </div>
    </>
  );
}
