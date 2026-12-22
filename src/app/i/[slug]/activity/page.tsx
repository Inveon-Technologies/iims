import type { Metadata } from "next";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { auditEntries } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { describeChange } from "@/lib/activity";

export const metadata: Metadata = { title: "Activity" };

const PAGE_SIZE = 50;
// What wrote the entry when no signed-in person did.
const doers: Record<string, string> = { enquiry: "Enquiry form", payment: "Online payment" };

export default async function ActivityPage({ params, searchParams }: PageProps<"/i/[slug]/activity">) {
  const { slug } = await params;
  const { user, institute } = await requireManager(slug);
  const before = Number((await searchParams).before);

  const entries = await asUser(user.id, (tx) =>
    tx
      .select()
      .from(auditEntries)
      .where(
        and(
          eq(auditEntries.instituteId, institute.id),
          // Typing in a syllabus or reordering it would bury everything else. Both stay in the record.
          sql`not (${auditEntries.entityType} = 'topic' and ${auditEntries.action} = 'created')`,
          // A changed call date always comes with the call itself, which is shown.
          sql`${auditEntries.changes} - 'position' - 'next_call_on' <> '{}'`,
          Number.isSafeInteger(before) && before > 0 ? lt(auditEntries.id, before) : undefined,
        ),
      )
      .orderBy(desc(auditEntries.id))
      .limit(PAGE_SIZE + 1),
  );
  const page = entries.slice(0, PAGE_SIZE);
  const time = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: institute.timezone,
  });

  return (
    <>
      <PageTitle title="Activity" />
      <Card>
        {page.length === 0 && <p>Nothing recorded yet.</p>}
        <ol className="divide-y divide-stone-200">
          {page.map((entry) => (
            <li key={entry.id} className="py-3">
              <p>
                <span className="font-medium">{entry.actorName ?? doers[entry.entityType] ?? "System"}</span> {describeChange(entry)}
              </p>
              <time dateTime={entry.createdAt.toISOString()} className="text-sm text-stone-600">
                {time.format(entry.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      </Card>
      {entries.length > PAGE_SIZE && (
        <ButtonLink href={`?before=${page[page.length - 1].id}`} variant="secondary" className="mt-4">
          Show older
        </ButtonLink>
      )}
    </>
  );
}
