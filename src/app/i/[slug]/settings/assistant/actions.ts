"use server";

import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { aiSettings } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { env } from "@/lib/env";
import type { FormState } from "@/lib/forms";

export async function setAssistant(slug: string, isOn: boolean): Promise<FormState> {
  const { user, institute } = await requireOwner(slug);
  if (isOn && !env().ANTHROPIC_API_KEY) return { error: "Inveon has not set up the assistant yet." };
  await asUser(user.id, (tx) =>
    tx
      .insert(aiSettings)
      .values({ instituteId: institute.id, isOn })
      .onConflictDoUpdate({ target: aiSettings.instituteId, set: { isOn, updatedAt: new Date() } }),
  );
  revalidatePath(`/i/${slug}`, "layout");
  return { success: isOn ? "The AI assistant is on. Teachers see it when they mark work." : "The AI assistant is off." };
}
