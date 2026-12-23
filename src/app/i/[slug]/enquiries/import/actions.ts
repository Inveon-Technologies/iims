"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db";
import { enquiries } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { enquiryKey, readEnquiries } from "@/lib/enquiry-import";
import type { ImportState } from "@/lib/imports";
import { rejected } from "@/lib/rejected";
import { today } from "@/lib/teaching";

/** Shows what a list would do, or adds its enquiries. Either every row is added or none. */
export async function importEnquiries(slug: string, _state: ImportState, form: FormData): Promise<ImportState> {
  const access = await requireArea(slug, "enquiries");
  const { user, institute } = access;
  const branch = z.uuid().safeParse(form.get("branchId"));
  if (!branch.success) return { error: "Choose a branch." };
  const branchId = branch.data;
  try {
    const result = await asUser(user.id, async (tx): Promise<ImportState> => {
      // Two people importing the same list take turns, so the second one finds the first one's rows.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${branchId}, 1))`);
      const { branchList, courseList } = await loadChoices(tx, access);
      if (!branchList.some(({ id }) => id === branchId)) return { error: "Choose a branch." };
      const present = await tx
        .select({ name: enquiries.name, phone: enquiries.phone })
        .from(enquiries)
        .where(and(eq(enquiries.branchId, branchId), eq(enquiries.status, "open")));
      const rows = readEnquiries(String(form.get("rows") ?? ""), {
        branchId, courses: courseList, today: today(institute.timezone).date, existing: new Set(present.map((row) => enquiryKey(row.name, row.phone))),
      });
      if (typeof rows === "string") return { error: rows };
      if (form.get("intent") !== "save" || rows.some((row) => row.problems.length > 0)) {
        return { rows: rows.map(({ line, name, details, problems, exists }) => ({ line, name, details, problems, exists })) };
      }
      const fresh = rows.flatMap((row) => (row.exists || !row.enquiry ? [] : [{ ...row.enquiry, instituteId: institute.id }]));
      if (fresh.length > 0) await tx.insert(enquiries).values(fresh);
      return { added: fresh.length, skipped: rows.length - fresh.length };
    });
    if (result.added !== undefined) revalidatePath(`/i/${slug}`, "layout");
    return result;
  } catch (error) {
    return { error: rejected(error, {}).error };
  }
}
