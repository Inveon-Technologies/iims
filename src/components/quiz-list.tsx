import Link from "next/link";
import { formatMarks, formatMoment } from "@/lib/assignments";
import { isFinished, isOver, isReleased, type Quiz, type QuizRow } from "@/lib/quizzes";
import { Badge } from "./ui";

export function QuizList({ slug, rows, timezone, leads, showBatch = false }: {
  slug: string; rows: QuizRow[]; timezone: string; leads: (branchId: string) => boolean; showBatch?: boolean;
}) {
  return (
    <ul className="divide-y divide-stone-200">
      {rows.map((row) => (
        <li key={row.quiz.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
          <div className="min-w-0">
            <Link href={`/i/${slug}/quizzes/${row.quiz.id}`} className="font-medium break-words text-teal-800 underline">{row.quiz.name}</Link>
            <p className="text-sm text-stone-600">
              {showBatch && `${row.batch}. `}{row.quiz.mode === "paper" ? "On paper" : "Online"}, {formatMoment(row.quiz.opensAt, timezone)}
            </p>
          </div>
          {leads(row.quiz.branchId) ? <TeacherBadge {...row} /> : <StudentBadge {...row} />}
        </li>
      ))}
    </ul>
  );
}

/** Where a quiz stands for the people who prepare it. */
export function QuizState({ quiz }: { quiz: Quiz }) {
  if (!quiz.isActive) return <Badge muted>Removed</Badge>;
  if (!quiz.publishedAt) return <Badge muted>Draft, not shown yet</Badge>;
  if (isReleased(quiz)) return <Badge>Results are out</Badge>;
  if (isOver(quiz)) return <Badge tone="alert">Results to release</Badge>;
  return quiz.mode === "online" && quiz.opensAt <= new Date() ? <Badge>Open now</Badge> : <Badge muted>Planned</Badge>;
}

const TeacherBadge = ({ quiz, taken, toMark }: QuizRow) => (
  <p className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
    {toMark > 0 && <Badge tone="alert">{toMark} to mark</Badge>}
    {quiz.mode === "online" && quiz.publishedAt && `${taken} started`}
    <QuizState quiz={quiz} />
  </p>
);

/** Where a quiz stands for one student. */
export function StudentBadge({ quiz, attempt, paper, marks, highest }: QuizRow) {
  if (quiz.mode === "paper") {
    if (paper) return <Badge>{paper.marks === null ? "Absent" : `${formatMarks(paper.marks, highest ?? 0)} marks`}</Badge>;
    if (isReleased(quiz)) return <Badge muted>No marks for you</Badge>;
    return <Badge muted>{isOver(quiz) ? "Waiting for results" : "Planned"}</Badge>;
  }
  if (attempt && isFinished(attempt)) {
    return isReleased(quiz) ? <Badge>{formatMarks(marks, highest ?? 0)} marks</Badge> : <Badge muted>Handed in</Badge>;
  }
  if (attempt) return <Badge tone="alert">Go on writing</Badge>;
  if (isOver(quiz) || isReleased(quiz)) return <Badge tone="alert">Not taken</Badge>;
  return quiz.opensAt <= new Date() ? <Badge>Open now</Badge> : <Badge muted>Planned</Badge>;
}
