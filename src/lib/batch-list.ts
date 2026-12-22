import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { batches, batchRoster, branches, courses } from "@/db/schema";
import { loadProgress } from "./teaching";

/** Every batch the person may see, with what its card shows. */
export async function loadBatches(tx: Transaction, instituteId: string) {
  const rows = await tx
    .select({ batch: batches, course: courses.name, branch: branches.name })
    .from(batches)
    .innerJoin(courses, eq(courses.id, batches.courseId))
    .innerJoin(branches, eq(branches.id, batches.branchId))
    .where(eq(batches.instituteId, instituteId))
    .orderBy(desc(batches.isActive), asc(batches.startsAt), asc(batches.name));
  const roster = await tx.select().from(batchRoster).where(eq(batchRoster.instituteId, instituteId)).orderBy(asc(batchRoster.name));
  const progress = await loadProgress(tx, instituteId);
  return {
    roster,
    list: rows.map((row) => {
      const people = roster.filter((person) => person.batchId === row.batch.id);
      return {
        ...row,
        teachers: people.filter((person) => person.role === "teacher").map((person) => person.name),
        students: people.filter((person) => person.role === "student").length,
        progress: progress.get(row.batch.id),
      };
    }),
  };
}
