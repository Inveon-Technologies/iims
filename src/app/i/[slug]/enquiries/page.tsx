import type { Metadata } from "next";
import { and, asc, desc, eq, ilike, lte, or } from "drizzle-orm";
import Link from "next/link";
import { FailedLeads } from "@/components/failed-leads";
import { contains, PAGE_SIZE, Pages, readPage, readText, Search, Tabs } from "@/components/list-tools";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, courses, enquiries, leadAccounts, leadEvents } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { phoneSearch, sourceLabels } from "@/lib/enquiries";
import { formatDay, today } from "@/lib/teaching";
import { sortLead } from "./actions";

export const metadata: Metadata = { title: "Enquiries" };

const views = { call: "To call", open: "All open", admitted: "Admitted", lost: "Not joining" } as const;
type View = keyof typeof views;

export default async function EnquiriesPage({ params, searchParams }: PageProps<"/i/[slug]/enquiries">) {
  const { slug } = await params;
  const { user, institute } = await requireArea(slug, "enquiries");
  const query = await searchParams;
  const view: View = typeof query.view === "string" && query.view in views ? (query.view as View) : "call";
  const search = readText(query.q);
  const page = readPage(query.page);
  const { date } = today(institute.timezone);
  const digits = phoneSearch(search);

  const failed = await asUser(user.id, (tx) =>
    tx
      .select({ event: leadEvents, account: leadAccounts.name, channel: leadAccounts.channel })
      .from(leadEvents)
      .innerJoin(leadAccounts, eq(leadAccounts.id, leadEvents.accountId))
      .where(and(eq(leadEvents.instituteId, institute.id), eq(leadEvents.status, "failed")))
      .orderBy(desc(leadEvents.createdAt))
      .limit(PAGE_SIZE),
  );
  const rows = await asUser(user.id, (tx) =>
    tx
      .select({ enquiry: enquiries, course: courses.name, branch: branches.name })
      .from(enquiries)
      .innerJoin(branches, eq(branches.id, enquiries.branchId))
      .leftJoin(courses, eq(courses.id, enquiries.courseId))
      .where(
        and(
          eq(enquiries.instituteId, institute.id),
          // A search looks everywhere, because staff rarely know which list a person is in.
          search
            ? or(
                ilike(enquiries.name, contains(search)),
                digits.length >= 4 ? ilike(enquiries.phoneKey, contains(digits)) : undefined,
              )
            : and(
                eq(enquiries.status, view === "call" ? "open" : view),
                view === "call" ? lte(enquiries.nextCallOn, date) : undefined,
              ),
        ),
      )
      .orderBy(...(view === "call" && !search ? [asc(enquiries.nextCallOn)] : []), desc(enquiries.createdAt))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  );
  const base = `/i/${slug}/enquiries`;

  return (
    <>
      <PageTitle title="Enquiries">
        <span className="flex gap-2">
          <ButtonLink href={`${base}/forms`} variant="secondary">Form links</ButtonLink>
          <ButtonLink href={`${base}/import`} variant="secondary">Import a list</ButtonLink>
          <ButtonLink href={`${base}/new`}>Add an enquiry</ButtonLink>
        </span>
      </PageTitle>
      <FailedLeads
        events={failed.map(({ event, account, channel }) => ({ ...event, account, isPage: channel === "page" }))}
        action={sortLead.bind(null, slug)}
      />
      <Search label="Search by name or phone" value={search} />
      {search ? (
        <p className="mb-4 text-sm">
          Results for “{search}”.{" "}
          <Link href={base} className="text-teal-800 underline">Clear the search</Link>
        </p>
      ) : (
        <Tabs
          label="Lists"
          items={Object.entries(views).map(([key, label]) => ({ href: `?view=${key}`, label, current: key === view }))}
        />
      )}
      <Card>
        {rows.length === 0 && (
          <p>{view === "call" && !search ? "Nobody to call today." : "No enquiries here."}</p>
        )}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map(({ enquiry, course, branch }) => (
            <li key={enquiry.id} className="flex flex-wrap items-center justify-between gap-x-4 py-3">
              <div>
                <Link href={`${base}/${enquiry.id}`} className="font-medium underline">{enquiry.name}</Link>{" "}
                <Badge muted>{sourceLabels[enquiry.source]}</Badge>
                <p className="text-sm text-stone-600">
                  {course ?? "No course chosen"}, {branch}
                  {enquiry.status === "open" && enquiry.nextCallOn && (
                    <>
                      . {enquiry.nextCallOn < date ? "Call was due on" : "Call on"} {formatDay(enquiry.nextCallOn)}
                    </>
                  )}
                </p>
              </div>
              <a href={`tel:${enquiry.phone.replace(/[^+\d]/g, "")}`} className="flex min-h-11 items-center text-teal-800 underline">
                {enquiry.phone}
              </a>
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={search ? { q: search } : { view }} />
    </>
  );
}
