import type { Metadata } from "next";
import { and, desc, eq, inArray } from "drizzle-orm";
import { ActionForm } from "@/components/action-form";
import { PAGE_SIZE, Pages, readPage } from "@/components/list-tools";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { messages, type MessageKind } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { Filters } from "../fees/tabs";
import { retryMessage } from "./actions";
import { MessageTabs } from "./tabs";

export const metadata: Metadata = { title: "Messages" };

const views = [
  { id: "all", name: "All messages" },
  { id: "failed", name: "Not sent" },
  { id: "waiting", name: "Waiting" },
];

function describe(kind: MessageKind, details: Record<string, unknown>) {
  if (kind === "fee_due") return `Fee of ${formatMoney(Number(details.amount))}, due on ${formatDay(String(details.due_on))}`;
  if (kind === "missed_class") return `Missed ${details.batch} on ${formatDay(String(details.held_on))}`;
  if (kind === "call_list") return `Calls to make in ${details.branch}: ${details.count}`;
  if (kind === "invitation") return `Invitation to join ${details.branch}`;
  if (kind === "subscription") return `Subscription until ${formatDay(String(details.until))}`;
  if (kind === "offer") return `Offer: ${details.offer}`;
  return "Test message";
}

export default async function MessagesPage({ params, searchParams }: PageProps<"/i/[slug]/messages">) {
  const { slug } = await params;
  const { user, institute, isOwner } = await requireManager(slug);
  const query = await searchParams;
  const view = views.find((item) => item.id === query.view)?.id ?? "all";
  const page = readPage(query.page);
  const rows = await asUser(user.id, (tx) =>
    tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.instituteId, institute.id),
          view === "failed" ? eq(messages.status, "failed") : undefined,
          view === "waiting" ? inArray(messages.status, ["queued", "sending"]) : undefined,
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  );
  const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: institute.timezone });

  return (
    <>
      <PageTitle title="Messages" />
      {isOwner && <MessageTabs slug={slug} current="list" />}
      <Filters filters={[{ label: "Show", name: "view", value: view, options: views }]} />
      <Card>
        {rows.length === 0 && (
          <p>{view === "all" ? "No messages yet. They appear here when reminders are turned on." : "No messages here."}</p>
        )}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div className="min-w-0">
                <p className="font-medium">{row.name}</p>
                <p className="text-sm">{describe(row.kind, row.details)}</p>
                <p className="text-sm break-words text-stone-600">
                  {row.channel === "push" ? "Notification to the phone app" : `${row.channel === "email" ? "Email" : "WhatsApp"} to ${row.recipient}`}, {time.format(row.sentAt ?? row.createdAt)}
                </p>
                {row.problem && <p className="text-sm text-red-700">{row.problem}{row.status === "queued" && " We will try again."}</p>}
              </div>
              {row.status === "sent" && <Badge>Sent</Badge>}
              {(row.status === "queued" || row.status === "sending") && <Badge muted>Waiting</Badge>}
              {row.status === "failed" && (
                <div className="flex items-center gap-3">
                  <Badge tone="alert">Not sent</Badge>
                  <ActionForm action={retryMessage.bind(null, slug, row.id)} submit="Try again" />
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={{ view }} />
    </>
  );
}
