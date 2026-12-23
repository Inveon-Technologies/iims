import type { Metadata } from "next";
import { and, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { OfferFields } from "@/components/offer-fields";
import { Badge, Button, ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, courses, enquiries, offers } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { offerState } from "@/lib/offers";
import { formatDay, today } from "@/lib/teaching";
import { sendOffer, setOfferActive, updateOffer } from "../actions";

export const metadata: Metadata = { title: "Offer" };

export default async function OfferPage({ params }: PageProps<"/i/[slug]/offers/[offerId]">) {
  const { slug, offerId } = await params;
  const { user, institute, isOwner, canManageBranch } = await requireArea(slug, "enquiries");
  requireId(offerId);
  const { date } = today(institute.timezone);
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ offer: offers, branch: branches.name, course: courses.name })
      .from(offers)
      .leftJoin(branches, eq(branches.id, offers.branchId))
      .leftJoin(courses, eq(courses.id, offers.courseId))
      .where(and(eq(offers.id, offerId), eq(offers.instituteId, institute.id)));
    if (!found) return null;
    const { branchId, courseId } = found.offer;
    const people = await tx
      .select({
        id: enquiries.id, name: enquiries.name, email: enquiries.email, phone: enquiries.phone, offersOk: enquiries.offersOk,
        course: courses.name, branch: branches.name,
        sent: sql<boolean>`exists (select 1 from messages m where m.enquiry_id = ${enquiries.id} and m.dedupe_key like 'offer:' || ${offerId} || ':%')`,
      })
      .from(enquiries)
      .innerJoin(branches, eq(branches.id, enquiries.branchId))
      .leftJoin(courses, eq(courses.id, enquiries.courseId))
      .where(
        and(
          eq(enquiries.instituteId, institute.id), eq(enquiries.status, "open"),
          branchId ? eq(enquiries.branchId, branchId) : undefined,
          courseId ? sql`(${enquiries.courseId} = ${courseId} or ${enquiries.courseId} is null)` : undefined,
        ),
      )
      .orderBy(desc(enquiries.createdAt))
      .limit(1000);
    return { ...found, people };
  });
  if (!data) notFound();
  const { offer, branch, course, people } = data;
  const state = offerState(offer, date);
  const canChange = isOwner || (offer.branchId !== null && canManageBranch(offer.branchId));
  const waiting = people.filter((person) => person.offersOk && !person.sent).slice(0, 500);
  const sent = people.filter((person) => person.sent);
  const notAgreed = people.filter((person) => !person.offersOk && !person.sent).length;

  return (
    <>
      <PageTitle title={offer.name}>
        <ButtonLink href={`/i/${slug}/offers`} variant="secondary">All offers</ButtonLink>
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-1 text-lg font-bold">Send it</h2>
          <p className="mb-4 text-sm text-stone-600">
            By email, and by WhatsApp when that is connected. Only people with an open enquiry who agreed to get offers are listed.
          </p>
          {state !== "Open" ? (
            <Notice tone="info">{state === "Coming" ? `You can send it from ${formatDay(offer.startsOn)}.` : "This offer is not open any more, so it cannot be sent."}</Notice>
          ) : waiting.length === 0 ? (
            <p>Nobody is waiting for this offer.</p>
          ) : (
            <ActionForm action={sendOffer.bind(null, slug, offer.id)} submit="Send offer">
              <fieldset>
                <legend className="mb-1 text-sm font-semibold">{waiting.length === 1 ? "1 person" : `${waiting.length} people`}</legend>
                <ul className="max-h-96 divide-y divide-stone-200 overflow-y-auto border-y border-stone-200">
                  {waiting.map((person) => (
                    <li key={person.id}>
                      <label className="flex min-h-11 items-center gap-3 py-2">
                        <input type="checkbox" name="people" value={person.id} defaultChecked className="size-5 shrink-0 accent-teal-700" />
                        <span className="min-w-0">
                          <span className="font-medium">{person.name}</span>
                          <span className="block text-sm break-words text-stone-600">
                            {person.course ?? "No course chosen"}, {person.branch}. {person.email ?? person.phone}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            </ActionForm>
          )}
          {notAgreed > 0 && (
            <p className="mt-4 text-sm text-stone-600">
              {notAgreed === 1 ? "1 more person has" : `${notAgreed} more people have`} not agreed to get offers. Ask them when you call, and tick it in their enquiry.
            </p>
          )}
          {sent.length > 0 && (
            <details className="mt-4 border-t border-stone-200 pt-2">
              <summary className="cursor-pointer py-2 font-semibold">Sent to {sent.length === 1 ? "1 person" : `${sent.length} people`}</summary>
              <ul className="text-sm">
                {sent.map((person) => (
                  <li key={person.id}><Link href={`/i/${slug}/enquiries/${person.id}`} className="inline-flex min-h-9 items-center underline">{person.name}</Link></li>
                ))}
              </ul>
            </details>
          )}
        </Card>
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p><Badge muted={state !== "Open"}>{state}</Badge> {course ?? "All courses"}, {branch ?? "all branches"}</p>
            {canChange && (
              <form action={setOfferActive.bind(null, slug, offer.id, !offer.isActive)}>
                <Button variant="secondary">{offer.isActive ? "End offer" : "Bring back"}</Button>
              </form>
            )}
          </div>
          {canChange ? (
            <ActionForm action={updateOffer.bind(null, slug, offer.id)} submit="Save offer" variant="secondary">
              <OfferFields offer={offer} date={date} />
            </ActionForm>
          ) : (
            <>
              {offer.details && <p className="break-words whitespace-pre-line">{offer.details}</p>}
              <p className="mt-2 text-sm text-stone-600">{formatDay(offer.startsOn)} to {formatDay(offer.endsOn)}. The owner made this offer for every branch.</p>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
