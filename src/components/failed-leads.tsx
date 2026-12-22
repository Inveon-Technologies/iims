import { RowForm } from "./action-form";
import { Card } from "./ui";
import type { leadEvents } from "@/db/schema";
import type { FormState } from "@/lib/forms";

type Event = typeof leadEvents.$inferSelect & { account: string; isPage: boolean };

/** Leads that could not become an enquiry by themselves, with everything we know about them. */
export function FailedLeads({ events, action }: { events: Event[]; action: (id: string, again: boolean) => Promise<FormState> }) {
  if (events.length === 0) return null;
  return (
    <Card className="mb-6 border-marigold-500">
      <h2 className="text-lg font-bold">Leads that need you</h2>
      <ul className="divide-y divide-stone-200">
        {events.map(({ id, details, problem, account, isPage }) => (
          <li key={id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
            <div className="min-w-0">
              <p className="font-medium break-words">{details.name ?? "Name not known"}{details.email && `, ${details.email}`}</p>
              {details.message && <p className="text-sm break-words whitespace-pre-line">{details.message}</p>}
              <p className="text-sm text-stone-600">From {account}. {problem}</p>
            </div>
            <div className="flex gap-5">
              {isPage && <RowForm action={action.bind(null, id, true)} submit="Try again" label={`Try the lead from ${details.name ?? account} again`} />}
              <RowForm action={action.bind(null, id, false)} submit="Done" label={`Remove the lead from ${details.name ?? account}`} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
