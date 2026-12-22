import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { readMonth, sheets } from "@/lib/exports";
import { addMonths } from "@/lib/money";
import { today } from "@/lib/teaching";
import { Filters } from "../fees/tabs";

export const metadata: Metadata = { title: "Reports" };

const monthName = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function ReportsPage({ params, searchParams }: PageProps<"/i/[slug]/reports">) {
  const { slug } = await params;
  const { user, institute, canManageBranch } = await requireManager(slug);
  const query = await searchParams;
  const { date } = today(institute.timezone);
  const month = readMonth(query.month, date);
  const branchList = (
    await asUser(user.id, (tx) =>
      tx.select({ id: branches.id, name: branches.name }).from(branches)
        .where(eq(branches.instituteId, institute.id)).orderBy(asc(branches.name)),
    )
  ).filter((branch) => canManageBranch(branch.id));
  const branchId = branchList.find((branch) => branch.id === query.branch)?.id ?? "";
  const label = (value: string) => monthName.format(new Date(`${value}-01T00:00:00Z`));
  const recent = Array.from({ length: 24 }, (_, index) => addMonths(`${date.slice(0, 7)}-01`, -index).slice(0, 7));
  const months = [...new Set([...recent, month])].map((id) => ({ id, name: label(id) }));
  const list = Object.entries(sheets);

  return (
    <>
      <PageTitle title="Reports" />
      <p className="mb-4 max-w-2xl text-stone-700">
        Download spreadsheets for Excel or Google Sheets. They hold personal details, so each download is written in the
        activity record.
      </p>
      <Filters
        filters={[
          { label: "Month", name: "month", value: month, options: months },
          { label: "Branch", name: "branch", value: branchId, all: "All branches", options: branchList },
        ]}
      />
      {[true, false].map((monthly) => (
        <Card key={String(monthly)} className="mb-6">
          <h2 className="text-lg font-bold">{monthly ? label(month) : "Everything until today"}</h2>
          <ul className="divide-y divide-stone-200">
            {list.filter(([, sheet]) => sheet.monthly === monthly).map(([id, sheet]) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div>
                  <p className="font-medium">{sheet.title}</p>
                  <p className="text-sm text-stone-600">{sheet.about}</p>
                </div>
                <ButtonLink
                  href={`/i/${slug}/reports/${id}?${new URLSearchParams({ ...(monthly && { month }), ...(branchId && { branch: branchId }) })}`}
                  variant="secondary"
                  prefetch={false}
                  download
                  aria-label={`Download ${sheet.title}`}
                >
                  Download
                </ButtonLink>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}
