import type { assignments, submissions } from "@/db/schema";
import { formatMarks } from "@/lib/assignments";
import { Badge } from "./ui";

/** Where one student's work stands. */
export function WorkBadge({ work, assignment }: {
  work: Pick<typeof submissions.$inferSelect, "status" | "marks" | "isLate"> | null | undefined;
  assignment: Pick<typeof assignments.$inferSelect, "dueAt" | "maxMarks">;
}) {
  if (work?.status === "returned") return <Badge>{formatMarks(work.marks!, assignment.maxMarks)} marks</Badge>;
  if (work?.status === "redo") return <Badge tone="alert">Do again</Badge>;
  if (work?.status === "handed_in") return <Badge muted>{work.isLate ? "Handed in late" : "Handed in"}</Badge>;
  if (assignment.dueAt < new Date()) return <Badge tone="alert">Not handed in</Badge>;
  return <Badge muted>Not handed in yet</Badge>;
}
