import "server-only";
import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { offers } from "@/db/schema";

export const isOpenOffer = (date: string) => and(eq(offers.isActive, true), lte(offers.startsOn, date), gte(offers.endsOn, date));

/** Someone who has not chosen a course hears of the offers for all of them. */
export const fitsEnquiry = ({ branchId, courseId }: { branchId: string; courseId: string | null }) =>
  and(
    or(isNull(offers.branchId), eq(offers.branchId, branchId)),
    courseId ? or(isNull(offers.courseId), eq(offers.courseId, courseId)) : undefined,
  );

type Offer = { isActive: boolean; startsOn: string; endsOn: string };

export function offerState({ isActive, startsOn, endsOn }: Offer, date: string) {
  if (!isActive) return "Ended";
  if (endsOn < date) return "Over";
  return startsOn > date ? "Coming" : "Open";
}
