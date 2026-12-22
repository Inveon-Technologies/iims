import { Clock, UserRound } from "lucide-react";
import Link from "next/link";
import { formatDays, formatTimes, type Batch, type Progress as ProgressValue } from "@/lib/teaching";
import { Badge, Card, Progress } from "./ui";

export function BatchCard({ slug, batch, course, branch, teachers, students, progress }: {
  slug: string;
  batch: Batch;
  course: string;
  branch?: string;
  teachers: string[];
  /** Left out for students, who do not see each other. */
  students?: number;
  progress?: ProgressValue;
}) {
  return (
    <Card className="relative flex h-full flex-col gap-3 transition-shadow hover:border-stone-300 hover:shadow-md">
      <div>
        <h3 className="text-lg leading-snug font-bold">
          <Link href={`/i/${slug}/batches/${batch.id}`} className="hover:underline after:absolute after:inset-0 after:rounded-2xl">
            {batch.name}
          </Link>{" "}
          {!batch.isActive && <Badge muted>Closed</Badge>}
        </h3>
        <p className="text-sm text-stone-600">
          {course}
          {branch && `, ${branch}`}
        </p>
      </div>
      <p className="flex gap-2 text-sm">
        <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-teal-700" />
        <span>
        {formatDays(batch.weekdays)}, {formatTimes(batch)}
        {batch.room && `, ${batch.room}`}
        </span>
      </p>
      <p className="flex gap-2 text-sm">
        <UserRound aria-hidden className="mt-0.5 size-4 shrink-0 text-teal-700" />
        <span>
        {teachers.length ? `Teacher: ${new Intl.ListFormat("en").format(teachers)}` : "No teacher yet"}
        {students !== undefined && `. Students: ${students}`}
        </span>
      </p>
      <div className="mt-auto pt-1"><Progress {...(progress ?? { done: 0, total: 0 })} /></div>
    </Card>
  );
}
