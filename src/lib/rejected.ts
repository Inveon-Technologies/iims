import { databaseError } from "@/db/as-user";
import type { FormState } from "./forms";

const PERMISSION_DENIED = "42501";

/**
 * Turns a refusal from the database into words beside the right field. `taken` maps the
 * name of a unique constraint to the field it protects and the message to show.
 */
export function rejected(
  error: unknown,
  values: Record<string, string>,
  taken: Record<string, [field: string, message: string]> = {},
): FormState {
  const problem = databaseError(error);
  if (problem?.code === PERMISSION_DENIED) return { error: "You do not have the right to do this.", values };
  const match = problem?.constraint && taken[problem.constraint];
  if (!match) throw error;
  return { error: "Check the highlighted fields.", fields: { [match[0]]: match[1] }, values };
}
