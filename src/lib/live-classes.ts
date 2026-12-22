import "server-only";
import { and, asc, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import { databaseError, type Transaction } from "@/db/as-user";
import { batches, liveClasses } from "@/db/schema";
import type { FormState } from "./forms";
import { rejected } from "./rejected";

export type LiveClass = typeof liveClasses.$inferSelect;

// The database keeps to the same times.
const OPENS_BEFORE_MS = 15 * 60_000;
const OPEN_AFTER_MS = 30 * 60_000;

const refusals: Record<string, string> = {
  no_link: "The teacher has not added the link yet.",
  too_early: "The link opens 15 minutes before the class starts.",
  class_over: "This class is over.",
  not_started: "You can give feedback once the class has started.",
  too_many_questions: "You have asked 20 questions in this class already.",
  batch_closed: "This batch is closed.",
};

export function refused(error: unknown, values: Record<string, string> = {}): FormState {
  const message = refusals[databaseError(error)?.message ?? ""];
  return message ? { error: message, values } : rejected(error, values);
}

export const canJoin = ({ startsAt, endsAt, isOnline }: LiveClass, now = Date.now()) =>
  isOnline && now >= startsAt.getTime() - OPENS_BEFORE_MS && now <= endsAt.getTime() + OPEN_AFTER_MS;

export const stateOf = ({ startsAt, endsAt }: LiveClass, now = new Date()) =>
  now < startsAt ? "planned" : now <= endsAt ? "now" : "over";

/** Coming classes with the next one first, or earlier ones with the latest first. */
export function loadLiveClasses(tx: Transaction, where: SQL | undefined, coming: boolean, limit: number, offset = 0) {
  return tx
    .select({
      lesson: liveClasses,
      batch: batches.name,
      // Counted only for those who can answer.
      open: sql<number>`(
        select count(*)::int from class_questions q
        where q.class_id = ${liveClasses.id} and q.is_active and q.answer is null and q.batch_id in (select app_private.led_batches())
      )`,
    })
    .from(liveClasses)
    .innerJoin(batches, eq(batches.id, liveClasses.batchId))
    .where(and(eq(liveClasses.isActive, true), coming ? gte(liveClasses.endsAt, sql`now()`) : sql`${liveClasses.endsAt} < now()`, where))
    .orderBy(coming ? asc(liveClasses.startsAt) : desc(liveClasses.startsAt), liveClasses.id)
    .limit(limit)
    .offset(offset);
}
export type LiveClassRow = Awaited<ReturnType<typeof loadLiveClasses>>[number];
