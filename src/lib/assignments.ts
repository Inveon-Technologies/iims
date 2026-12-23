import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { databaseError, type Transaction } from "@/db/as-user";
import { assignmentFiles, assignments, submissions, type FileKind } from "@/db/schema";
import type { FormState } from "./forms";
import { rejected } from "./rejected";

export type Work = typeof submissions.$inferSelect;
export type WorkFile = { id: string; name: string; kind: FileKind; size: number };

/** What the database says when work cannot be changed, in words for the person. */
const refusals: Record<string, string> = {
  too_late: "The time to hand this in is over. Ask your teacher.",
  already_handed_in: "You have handed this in already. Take it back first if you want to change it.",
  already_marked: "Your teacher has marked this already.",
  nothing_to_hand_in: "Add a photo or a PDF, or write an answer.",
  too_many_files: "There is room for 10 files. Remove one first.",
  criteria_used: "Some students already have marks, so the criteria cannot change.",
  scores_wrong: "The criteria have changed. Open this page again before you mark.",
  work_changed: "The student changed this work while you were looking at it. Open it again before you mark it.",
};

export function refused(
  error: unknown,
  values: Record<string, string> = {},
  taken: Parameters<typeof rejected>[2] = {},
): FormState {
  const message = refusals[databaseError(error)?.message ?? ""];
  return message ? { error: message, values } : rejected(error, values, taken);
}

/** Files without their content. Leave out the submission for the files of the teacher. */
export const loadFiles = (tx: Transaction, assignmentId: string, submissionId?: string): Promise<WorkFile[]> =>
  tx
    .select({ id: assignmentFiles.id, name: assignmentFiles.name, kind: assignmentFiles.kind, size: assignmentFiles.size })
    .from(assignmentFiles)
    .where(
      and(
        eq(assignmentFiles.assignmentId, assignmentId),
        submissionId ? eq(assignmentFiles.submissionId, submissionId) : isNull(assignmentFiles.submissionId),
      ),
    )
    .orderBy(asc(assignmentFiles.createdAt));

/** Work to mark in the batches a person leads, and their own work that is still to hand in. */
export const isToDo = (userId: string) => sql<boolean>`(
  exists (
    select 1 from submissions s where s.assignment_id = ${assignments.id} and s.status = 'handed_in'
      and s.batch_id in (select app_private.led_batches())
  ) or (
    (${assignments.dueAt} > now() or ${assignments.allowLate} or exists (
      select 1 from submissions s join memberships m on m.id = s.membership_id
      where s.assignment_id = ${assignments.id} and m.user_id = ${userId} and s.status = 'redo'
    ))
    and exists (
      select 1 from batch_members bm join memberships m on m.id = bm.membership_id
      where bm.batch_id = ${assignments.batchId} and bm.is_active and m.user_id = ${userId} and m.role = 'student'
        and not exists (
          select 1 from submissions s where s.assignment_id = ${assignments.id} and s.membership_id = m.id
            and s.status in ('handed_in', 'returned')
        )
    )
  )
)`;

/** A moment in the institute's own time, such as "4 Jan 2027, 6:00 pm". */
export const formatMoment = (moment: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone }).format(moment);

/** The same moment as the values of a date field and a time field. */
export const splitMoment = (moment: Date, timeZone: string) => ({
  day: new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(moment),
  time: new Intl.DateTimeFormat("en-GB", { timeZone, timeStyle: "short" }).format(moment),
});

export const formatMarks = (marks: number, max: number) => `${marks} of ${max}`;
