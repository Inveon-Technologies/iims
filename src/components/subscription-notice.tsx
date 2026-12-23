import { eq } from "drizzle-orm";
import Link from "next/link";
import { asUser } from "@/db";
import { plans, subscriptions } from "@/db/schema";
import { formatDay } from "@/lib/dates";
import { inApp } from "@/lib/in-app";
import { today } from "@/lib/teaching";
import { Notice } from "./ui";

const WARN_DAYS = 7;

/** Shown to staff above every page in the last week, and after the end. */
export async function SubscriptionNotice({ slug, userId, institute, isOwner }: {
  slug: string; userId: string; institute: { id: string; timezone: string }; isOwner: boolean;
}) {
  const [row] = await asUser(userId, (tx) =>
    tx
      .select({ until: subscriptions.until, planId: subscriptions.planId, offer: plans.id })
      .from(subscriptions)
      // Nothing can end before there is a plan to choose.
      .innerJoin(plans, eq(plans.isActive, true))
      .where(eq(subscriptions.instituteId, institute.id))
      .limit(1),
  );
  const { date } = today(institute.timezone);
  const soon = new Date(Date.parse(date) + WARN_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (!row || row.until > soon) return null;
  const what = row.planId ? "subscription" : "free trial";
  const ended = row.until < date;
  return (
    <div className="mb-6 print:hidden">
      <Notice tone={ended ? "error" : "info"}>
        {ended
          ? `The ${what} ended on ${formatDay(row.until)}. New students cannot be added.`
          : `The ${what} ends on ${formatDay(row.until)}.`}{" "}
        {isOwner ? <Link href={`/i/${slug}/subscription`} className="font-medium underline">{(await inApp()) ? "See the subscription" : "See the plans"}</Link> : "Please tell the owner."}
      </Notice>
    </div>
  );
}
