import type { workChecks } from "@/db/schema";

export type Check = Pick<typeof workChecks.$inferSelect, "submissionId" | "handedInAt" | "status">;

/**
 * The newest check of work as it was handed in last. Checks come oldest first.
 * The times are compared here, because the database keeps them more exactly than a Date does.
 */
export const currentCheck = <T extends Check>(work: { id: string; status: string; handedInAt: Date | null }, checks: T[]) =>
  work.status === "handed_in"
    ? checks.findLast((check) => check.submissionId === work.id && check.handedInAt.getTime() === work.handedInAt?.getTime())
    : undefined;
