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
    <Card className="h-full space-y-3">
      <div>
        <h3 className="font-semibold">
          <Link href={`/i/${slug}/batches/${batch.id}`} className="underline">
            {batch.name}
          </Link>{" "}
          {!batch.isActive && <Badge muted>Closed</Badge>}
        </h3>
        <p className="text-sm text-stone-600">
          {course}
          {branch && `, ${branch}`}
        </p>
      </div>
      <p className="text-sm">
        {formatDays(batch.weekdays)}, {formatTimes(batch)}
        {batch.room && `, ${batch.room}`}
      </p>
      <p className="text-sm">
        {teachers.length ? `Teacher: ${new Intl.ListFormat("en").format(teachers)}` : "No teacher yet"}
        {students !== undefined && `. Students: ${students}`}
      </p>
      <Progress {...(progress ?? { done: 0, total: 0 })} />
    </Card>
  );
}
