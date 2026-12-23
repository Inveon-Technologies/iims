import { Award, CalendarCheck, Star, TrendingUp } from "lucide-react";
import Link from "next/link";
import { formatMarks } from "@/lib/assignments";
import { pointRules, type StudentProgress } from "@/lib/progress";
import { formatDay } from "@/lib/teaching";
import { Stat } from "./stat";
import { Badge, Card, Progress } from "./ui";

const monthName = (key: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));

export function ProgressReport({ slug, progress, timezone }: { slug: string; progress: StudentProgress; timezone: string }) {
  const { points, badges, presence, marked, months } = progress;
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: timezone });
  const average = marked.length ? Math.round(marked.reduce((sum, { percent }) => sum + percent, 0) / marked.length) : null;
  return (
    <div className="space-y-6">
      <dl className="grid gap-4 sm:grid-cols-3">
        <Stat icon={Star} label="Points" value={points} note="Earned so far" />
        <Stat
          icon={CalendarCheck} label="Attendance" note={`${presence.present} of ${presence.total} classes`}
          value={presence.total ? `${Math.round((presence.present / presence.total) * 100)}%` : "None yet"}
        />
        <Stat
          icon={TrendingUp} label="Average marks" value={average === null ? "None yet" : `${average}%`}
          note={`From ${marked.length} marked ${marked.length === 1 ? "piece" : "pieces"} of work`}
        />
      </dl>
      <Card>
        <h2 className="text-lg font-bold">Badges</h2>
        <p className="text-sm text-stone-600">{badges.filter(({ earned }) => earned).length} of {badges.length} earned</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {badges.map(({ name, text, need, have, earned }) => (
            <li key={name} className="flex items-center gap-3">
              <span className={`grid size-11 shrink-0 place-items-center rounded-full ${earned ? "bg-marigold-200 text-marigold-900" : "bg-stone-100 text-stone-500"}`}>
                <Award aria-hidden className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{name}</span>
                <span className="block text-sm text-stone-600">{earned ? `Earned. ${text}` : `${text}${need > 1 ? `, ${have} so far` : ""}`}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {months.length > 1 && (
        <Card>
          <h2 className="text-lg font-bold">Average marks each month</h2>
          <ul className="mt-4 flex h-52 items-end gap-3 border-b border-stone-300 sm:gap-6">
            {months.map(({ key, percent, count }) => (
              <li key={key} className="flex h-full max-w-24 flex-1 flex-col items-center justify-end" title={`${monthName(key)}: ${percent}% from ${count} marked`}>
                <span className="text-sm font-medium tabular-nums">{percent}%</span>
                {/* The label above needs room of its own, so a full bar is a little lower than the box. */}
                <span aria-hidden className="mt-1 block w-10 rounded-t-md bg-teal-700" style={{ height: `${percent * 0.82}%` }} />
              </li>
            ))}
          </ul>
          <div aria-hidden className="mt-1 flex gap-3 text-xs text-stone-600 sm:gap-6">
            {months.map(({ key }) => <span key={key} className="max-w-24 flex-1 text-center">{monthName(key)}</span>)}
          </div>
        </Card>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <Card>
          <h2 className="text-lg font-bold">Marks</h2>
          {marked.length === 0 && <p className="mt-2 text-stone-600">Marks show here once they are given and released.</p>}
          <ul className="divide-y divide-stone-200">
            {marked.map(({ kind, id, name, at, marks, highest, percent }) => (
              <li key={`${kind}-${id}`} className="py-3">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0 break-words">{name}</span>
                  <span className="shrink-0 text-sm tabular-nums">{formatMarks(marks, highest)}, {percent}%</span>
                </div>
                <div aria-hidden className="my-1.5 h-2 rounded-full bg-stone-200">
                  <div className="h-full rounded-full bg-teal-700" style={{ width: `${percent}%` }} />
                </div>
                <p className="text-sm text-stone-600">{{ assignment: "Assignment", quiz: "Quiz", exam: "Exam", class: "" }[kind]}, {day.format(at)}</p>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-6">
          <Card className="space-y-4">
            <h2 className="text-lg font-bold">Syllabus</h2>
            {progress.batches.length === 0 && <p className="text-stone-600">No batch yet.</p>}
            {progress.batches.map((batch) => (
              <div key={batch.id}>
                <Link href={`/i/${slug}/batches/${batch.id}`} className="text-teal-800 underline">{batch.course}, {batch.name}</Link>
                <Progress done={batch.done} total={batch.total} />
              </div>
            ))}
          </Card>
          <Card>
            <h2 className="text-lg font-bold">Certificates</h2>
            {progress.certificates.length === 0 && <p className="mt-2 text-stone-600">None yet.</p>}
            <ul className="divide-y divide-stone-200">
              {progress.certificates.map(({ id, code, courseName, issuedOn, cancelledAt }) => (
                <li key={id} className="py-3">
                  <Link href={`/certificate/${code}`} className="text-teal-800 underline">{courseName}</Link> {cancelledAt && <Badge tone="alert">Cancelled</Badge>}
                  <p className="text-sm text-stone-600">Given on {formatDay(issuedOn)}</p>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <details className="-my-2.5">
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold">What earns points</summary>
              <dl className="mt-2 divide-y divide-stone-200 text-sm">
                {pointRules.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 py-2"><dt>{label}</dt><dd className="shrink-0 tabular-nums">{value}</dd></div>
                ))}
              </dl>
            </details>
          </Card>
        </div>
      </div>
    </div>
  );
}
