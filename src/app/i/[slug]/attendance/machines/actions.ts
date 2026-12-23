"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { machines } from "@/db/schema";
import { requireId, requireManager } from "@/lib/access";
import { formValues, invalid, machineForm, machineNumberForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";

const refresh = (slug: string) => revalidatePath(`/i/${slug}/attendance`, "layout");

export async function addMachine(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  const values = formValues(form);
  const parsed = machineForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  try {
    await asUser(user.id, (tx) => tx.insert(machines).values({ instituteId: institute.id, ...parsed.data }));
  } catch (error) {
    return rejected(error, values, { machines_serial_key: ["serial", "This machine is already added. If you did not add it, ask Inveon."] });
  }
  refresh(slug);
  return { success: "Machine added. Now enter the address below on the machine." };
}

export async function setMachineActive(slug: string, id: string, isActive: boolean) {
  const { user, institute } = await requireManager(slug);
  requireId(id);
  await asUser(user.id, (tx) =>
    tx.update(machines).set({ isActive: isActive === true }).where(and(eq(machines.id, id), eq(machines.instituteId, institute.id))),
  );
  refresh(slug);
}

export async function setNumber(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireManager(slug);
  const values = formValues(form);
  const parsed = machineNumberForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { membershipId, number } = parsed.data;
  try {
    await asUser(user.id, (tx) => tx.execute(sql`select set_machine_number(${membershipId}, ${number})`));
  } catch (error) {
    return rejected(error, values, { machine_numbers_number_key: ["number", "Another person in this branch has this number."] });
  }
  refresh(slug);
  return { success: "Number saved. Earlier times with this number are added too." };
}

export async function removeNumber(slug: string, membershipId: string) {
  const { user } = await requireManager(slug);
  requireId(membershipId);
  await asUser(user.id, (tx) => tx.execute(sql`select set_machine_number(${membershipId}, null)`));
  refresh(slug);
}
