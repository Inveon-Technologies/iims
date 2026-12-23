"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { databases } from "@/db";
import { session } from "@/db/schema";
import { requireUser } from "@/lib/access";
import { loadDevices } from "@/lib/devices";
import type { FormState } from "@/lib/forms";

export async function signOutDevice(id: string): Promise<FormState> {
  const user = await requireUser();
  await databases().auth.delete(session).where(and(eq(session.id, String(id)), eq(session.userId, user.id)));
  revalidatePath("/account/security");
  return {};
}

export async function signOutOthers(): Promise<FormState> {
  const user = await requireUser();
  const here = (await loadDevices(user.id)).find((device) => device.isHere);
  if (here) await databases().auth.delete(session).where(and(eq(session.userId, user.id), ne(session.id, here.id)));
  revalidatePath("/account/security");
  return { success: "You are signed out everywhere else." };
}
