"use server";

import { randomInt } from "node:crypto";
import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { requireUser } from "@/lib/access";
import { formValues, invalid, newInstituteForm, type FormState } from "@/lib/forms";
import { slugify } from "@/lib/paths";

export async function createInstitute(_state: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const parsed = newInstituteForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);

  const base = slugify(parsed.data.name);
  let slug = base;
  for (let attempt = 0; ; attempt++) {
    try {
      await asUser(user.id, (tx) => tx.execute(sql`select create_institute(${parsed.data.name}, ${slug})`));
      break;
    } catch (error) {
      const taken = databaseError(error)?.constraint === "institutes_slug_key";
      if (!taken || attempt === 4) throw error;
      slug = `${base}-${randomInt(1000, 10_000)}`;
    }
  }
  redirect(`/i/${slug}/branches/new`);
}
