"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db";
import type { Transaction } from "@/db/as-user";
import { admissions, batches, batchMembers, feePlans, memberDirectory } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { env } from "@/lib/env";
import type { FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";
import { seal } from "@/lib/seal";
import { createInvitation } from "@/lib/send-invitation";
import { readStudents, studentKey, type ImportRow, type Student } from "@/lib/student-import";
import { today } from "@/lib/teaching";
import { needsInvitation } from "@/lib/waiting-students";

export type ImportState = {
  error?: string;
  /** What each row would do. Only what the page shows is sent back. */
  rows?: Omit<ImportRow, "student">[];
  added?: number;
  skipped?: number;
};

async function addStudents(tx: Transaction, instituteId: string, branchId: string, students: Student[], members: Map<string, string>) {
  // Drizzle leaves out "fees", which is not a column of this table.
  const rows = students.map((student) => ({
    ...student, instituteId, branchId, membershipId: student.email ? (members.get(student.email) ?? null) : null,
  }));
  const saved = await tx.insert(admissions).values(rows).returning({ id: admissions.id });
  const plans = students.flatMap(({ fees }, index) =>
    fees
      ? [{
          instituteId, branchId, admissionId: saved[index].id, totalPaise: fees.amount,
          instalments: [{ due_on: fees.dueOn, amount: fees.amount }],
        }]
      : [],
  );
  if (plans.length > 0) await tx.insert(feePlans).values(plans);
  // Students who already have a login join the batch now. The others join it when they accept an invitation.
  const joining = rows.flatMap(({ batchId, membershipId }) =>
    batchId && membershipId ? [{ instituteId, branchId, batchId, membershipId }] : [],
  );
  if (joining.length > 0) await tx.insert(batchMembers).values(joining).onConflictDoNothing();
}

/** Shows what a list would do, or adds its students. Either every row is added or none. */
export async function importStudents(slug: string, _state: ImportState, form: FormData): Promise<ImportState> {
  const access = await requireArea(slug, "admissions");
  const { user, institute } = access;
  const branch = z.uuid().safeParse(form.get("branchId"));
  if (!branch.success) return { error: "Choose a branch." };
  const branchId = branch.data;
  const save = form.get("intent") === "save";

  try {
    const result = await asUser(user.id, async (tx): Promise<ImportState> => {
      // Two people importing the same list take turns, so the second one finds the students already there.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${branchId}, 0))`);
      const { branchList, courseList } = await loadChoices(tx, access);
      if (!branchList.some(({ id }) => id === branchId)) return { error: "Choose a branch." };
      const batchList = await tx
        .select({ id: batches.id, name: batches.name, courseId: batches.courseId })
        .from(batches)
        .where(and(eq(batches.branchId, branchId), eq(batches.isActive, true)));
      const present = await tx
        .select({ name: admissions.name, phone: admissions.phone, courseId: admissions.courseId })
        .from(admissions)
        .where(eq(admissions.branchId, branchId));
      const rows = readStudents(String(form.get("rows") ?? ""), {
        courses: courseList, batches: batchList, today: today(institute.timezone).date,
        existing: new Set(present.map((row) => studentKey(row.name, row.phone, row.courseId))),
      });
      if (typeof rows === "string") return { error: rows };

      const directory = await tx
        .select({ id: memberDirectory.id, email: memberDirectory.email, role: memberDirectory.role, status: memberDirectory.status })
        .from(memberDirectory)
        .where(eq(memberDirectory.branchId, branchId));
      const people = new Map(directory.map((person) => [person.email, person]));
      const members = new Map<string, string>();
      for (const row of rows) {
        const person = row.student?.email ? people.get(row.student.email) : undefined;
        if (!person) continue;
        if (person.role !== "student") row.problems.push("This email belongs to a staff member of the branch.");
        else if (person.status !== "active") row.problems.push("This student's access is stopped.");
        else members.set(person.email, person.id);
      }

      const preview = rows.map(({ line, name, phone, course, batch, admittedOn, problems, exists }) => ({
        line, name, phone, course, batch, admittedOn, problems, exists,
      }));
      if (!save || rows.some((row) => row.problems.length > 0)) return { rows: preview };
      const students = rows.flatMap((row) => (row.exists || !row.student ? [] : [row.student]));
      if (students.length > 0) await addStudents(tx, institute.id, branchId, students, members);
      return { added: students.length, skipped: rows.length - students.length };
    });
    if (result.added !== undefined) revalidatePath(`/i/${slug}`, "layout");
    return result;
  } catch (error) {
    return { error: rejected(error, {}).error };
  }
}

const AT_ONCE = 200;

/** Puts an invitation in the queue for students who have an email but were never invited. */
export async function inviteWaiting(slug: string): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "admissions");
  const count = await asUser(user.id, async (tx) => {
    const waiting = await tx
      .selectDistinctOn([admissions.branchId, admissions.email], {
        id: admissions.id, branchId: admissions.branchId, email: admissions.email,
      })
      .from(admissions)
      .where(and(eq(admissions.instituteId, institute.id), needsInvitation))
      .orderBy(asc(admissions.branchId), asc(admissions.email), asc(admissions.createdAt))
      .limit(AT_ONCE);
    for (const { id, branchId, email } of waiting) {
      const token = await createInvitation(tx, {
        instituteId: institute.id, branchId, email: email!, role: "student", invitedBy: user.id,
      });
      await tx.execute(sql`select queue_invitation(${id}, ${seal(env().AUTH_SECRET, token)}, ${user.name})`);
    }
    return waiting.length;
  });
  revalidatePath(`/i/${slug}`, "layout");
  if (count === 0) return { success: "Everyone with an email has been invited." };
  return { success: `${count === 1 ? "1 invitation is" : `${count} invitations are`} on the way. See Messages for the result.` };
}
