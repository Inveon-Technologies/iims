import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import Link from "next/link";
import { PAGE_SIZE, Pages, readPage, readText, Search } from "@/components/list-tools";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireInveon } from "@/lib/access";
import { formatDay } from "@/lib/dates";

export const metadata: Metadata = { title: "Institutes" };

type Row = { id: string; name: string; plan: string | null; until: string; ended: boolean; student_limit: number; students: number };

export default async function InstitutesPage({ searchParams }: PageProps<"/inveon">) {
  const user = await requireInveon();
  const query = await searchParams;
  const search = readText(query.q);
  const page = readPage(query.page);
  const { rows } = await asUser(user.id, (tx) =>
    tx.execute<Row>(sql`
      select id, name, plan, until::text, ended, student_limit, students
      from inveon_institutes(${search}, ${PAGE_SIZE + 1}, ${(page - 1) * PAGE_SIZE})`),
  );
  return (
    <>
      <PageTitle title="Institutes" />
      <Search label="Search by name" value={search} />
      <Card>
        {rows.length === 0 && <p>{search ? "No institute matches this search." : "No institutes yet."}</p>}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
              <div>
                {/* Not loaded ahead, because opening it is recorded for the institute. */}
                <Link href={`/inveon/institutes/${row.id}`} prefetch={false} className="font-medium underline">{row.name}</Link>
                <p className="text-sm text-stone-600">{row.students} of {row.student_limit} students</p>
              </div>
              <div className="sm:text-right">
                <p>{row.plan ?? "Free trial"}</p>
                <p className="text-sm text-stone-600">
                  {row.ended ? <Badge tone="alert">Ended on {formatDay(row.until)}</Badge> : `Until ${formatDay(row.until)}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={search ? { q: search } : {}} />
    </>
  );
}
