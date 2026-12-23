"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { certificates } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import type { FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

export async function giveCertificates(slug: string, batchId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireArea(slug, "teaching");
  requireId(batchId);
  const chosen = z.array(z.uuid()).max(1000).safeParse(form.getAll("student"));
  if (!chosen.success || chosen.data.length === 0) return { error: "Tick at least one student." };
  let given: number;
  try {
    const { rows } = await asUser(user.id, (tx) =>
      tx.execute<{ given: number }>(sql`select issue_certificates(${batchId}, ${sql.param(chosen.data)}::uuid[]) as given`),
    );
    given = rows[0].given;
  } catch (error) {
    return rejected(error, {});
  }
  revalidatePath(`/i/${slug}`, "layout");
  return { success: given === 1 ? "1 certificate given." : `${given} certificates given.` };
}

export async function cancelCertificate(slug: string, id: string): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "teaching");
  requireId(id);
  try {
    const { rowCount } = await asUser(user.id, (tx) =>
      tx.update(certificates).set({ cancelledAt: new Date() }).where(and(eq(certificates.id, id), eq(certificates.instituteId, institute.id))),
    );
    if (!rowCount) return { error: "You cannot cancel this certificate." };
  } catch (error) {
    if (databaseError(error)?.message !== "already_cancelled") return rejected(error, {});
  }
  revalidatePath(`/i/${slug}`, "layout");
  return {};
}
