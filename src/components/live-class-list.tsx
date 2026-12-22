import Link from "next/link";
import { formatMoment } from "@/lib/assignments";
import { stateOf, type LiveClass, type LiveClassRow } from "@/lib/live-classes";
import { Badge } from "./ui";

export function LiveClassList({ slug, rows, timezone, showBatch = false }: {
  slug: string; rows: LiveClassRow[]; timezone: string; showBatch?: boolean;
}) {
  return (
    <ul className="divide-y divide-stone-200">
      {rows.map(({ lesson, batch, open }) => (
        <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
          <div className="min-w-0">
            <Link href={`/i/${slug}/live/${lesson.id}`} className="font-medium break-words text-teal-800 underline">{lesson.name}</Link>
            <p className="text-sm text-stone-600">
              {showBatch && `${batch}. `}{lesson.isOnline ? "Online" : "In the room"}, {formatMoment(lesson.startsAt, timezone)}
            </p>
          </div>
          <p className="flex flex-wrap gap-2">
            {open > 0 && <Badge tone="alert">{open} to answer</Badge>}
            <LiveClassBadge lesson={lesson} />
          </p>
        </li>
      ))}
    </ul>
  );
}

export function LiveClassBadge({ lesson }: { lesson: LiveClass }) {
  if (!lesson.isActive) return <Badge muted>Cancelled</Badge>;
  const state = stateOf(lesson);
  if (state === "now") return <Badge>On now</Badge>;
  if (state === "planned") return <Badge muted>Planned</Badge>;
  return lesson.recordingLink ? <Badge>Recording</Badge> : <Badge muted>Over</Badge>;
}
