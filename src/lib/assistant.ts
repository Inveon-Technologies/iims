import "server-only";
import { and, eq } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { aiSettings } from "@/db/schema";
import { env } from "./env";

/** Whether teachers of the institute can ask the assistant: Inveon has set it up and the owner has turned it on. */
export async function hasAssistant(tx: Transaction, instituteId: string) {
  if (!env().ANTHROPIC_API_KEY) return false;
  const rows = await tx
    .select({ id: aiSettings.id })
    .from(aiSettings)
    .where(and(eq(aiSettings.instituteId, instituteId), eq(aiSettings.isOn, true)));
  return rows.length > 0;
}
