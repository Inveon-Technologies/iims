import type { Metadata } from "next";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FeeSummary } from "@/components/fee-summary";
import { PAGE_SIZE, Pages, readPage } from "@/components/list-tools";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, batches, branches, courses } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { loadFees } from "@/lib/fees";
import { formatMoney } from "@/lib/money";
import { formatDay, today } from "@/lib/teaching";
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
  const { user, institute, canManagePeople, canManageBranch, roles } = access;
  const { date } = today(institute.timezone);
  if (!canManagePeople) {
    if (!roles.includes("student")) notFound();
    return <OwnFees slug={slug} userId={user.id} instituteId={institute.id} date={date} />;
  }

  const query = await searchParams;
  const view = views.find((item) => item.id === query.view)?.id ?? "now";
  const page = readPage(query.page);
  const { rows, branchList, batchList, branchId, batchId } = await asUser(user.id, async (tx) => {
    const branchList = (
      await tx.select({ id: branches.id, name: branches.name }).from(branches)
        .where(eq(branches.instituteId, institute.id)).orderBy(asc(branches.name))
    ).filter((branch) => canManageBranch(branch.id));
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
    return { rows, branchList, batchList, branchId, batchId };
  });

  return (
    <>
      <PageTitle title="Fees" />
      <FeeTabs slug={slug} current="due" />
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
  const list = await asUser(userId, async (tx) => {
    const own = await tx
      .select({ id: admissions.id, course: courses.name })
      .from(admissions)
      .innerJoin(courses, eq(courses.id, admissions.courseId))
      .where(eq(admissions.instituteId, instituteId))
      .orderBy(desc(admissions.admittedOn));
    const result = [];
    for (const admission of own) result.push({ ...admission, fees: await loadFees(tx, admission.id) });
    return result;
  });
  return (
    <>
      <PageTitle title="My fees" />
      {list.every(({ fees }) => !fees) && <Card>Your fees have not been added yet.</Card>}
      <div className="max-w-2xl space-y-10">
        {list.map(({ id, course, fees }) => fees && (
          <section key={id}>
            <h2 className="mb-3 text-lg font-semibold">{course}</h2>
            <FeeSummary slug={slug} fees={fees} today={date} />
          </section>
        ))}
      </div>
    </>
  );
}
