import { databaseError } from "@/db/as-user";
import type { FormState } from "./forms";

const PERMISSION_DENIED = "42501";

// The subscription can refuse a new student on any screen that adds one.
const limits: Record<string, string> = {
  branch_limit: "Your plan has no room for another branch. The owner can choose a larger plan on the Subscription page.",
  needs_consent: "This student is under 18. Record the consent of a parent on their admission first.",
  storage_full: "The storage of your plan is full. Remove files, or ask the owner to choose a larger plan on the Subscription page.",
  student_limit: "Your plan has no room for more students. The owner can choose a larger plan on the Subscription page.",
  subscription_ended: "The subscription has ended, so students cannot be added. The owner can renew it on the Subscription page.",
};

/**
 * Turns a refusal from the database into words beside the right field. `taken` maps the
 * name of a constraint, or the words a database function raises, to a field and a message.
 */
export function rejected(
  error: unknown,
  values: Record<string, string>,
  taken: Record<string, [field: string, message: string]> = {},
): FormState {
  const problem = databaseError(error);
  if (problem?.code === PERMISSION_DENIED) return { error: "You do not have the right to do this.", values };
  const full = problem && limits[problem.message];
  if (full) return { error: full, values };
  const match = problem && taken[problem.constraint ?? problem.message];
  if (!match) throw error;
  return { error: "Check the highlighted fields.", fields: { [match[0]]: match[1] }, values };
}
