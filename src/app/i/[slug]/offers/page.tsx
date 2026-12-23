import type { Metadata } from "next";
import { desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { ActionForm, FormSelect } from "@/components/action-form";
import { OfferFields } from "@/components/offer-fields";
import { Badge, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, courses, offers } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { offerState } from "@/lib/offers";
import { formatDay, today } from "@/lib/teaching";
import { createOffer } from "./actions";

export const metadata: Metadata = { title: "Offers" };

export default async function OffersPage({ params }: PageProps<"/i/[slug]/offers">) {
  const { slug } = await params;
  const access = await requireArea(slug, "enquiries");
  const { user, institute, isOwner } = access;
  const { date } = today(institute.timezone);
  const { list, branchList, courseList } = await asUser(user.id, async (tx) => ({
    list: await tx
      .select({
        offer: offers, branch: branches.name, course: courses.name,
        people: sql<number>`(select count(distinct m.enquiry_id)::int from messages m
          where m.institute_id = ${institute.id} and m.enquiry_id is not null and m.dedupe_key like 'offer:' || ${offers.id} || ':%')`,
      })
      .from(offers)
      .leftJoin(branches, eq(branches.id, offers.branchId))
      .leftJoin(courses, eq(courses.id, offers.courseId))
      .where(eq(offers.instituteId, institute.id))
      .orderBy(desc(offers.isActive), desc(offers.endsOn))
      .limit(100),
    ...(await loadChoices(tx, access)),
  }));

  return (
    <>
      <PageTitle title="Offers" />
      <p className="mb-6 max-w-prose text-stone-700">
        An offer appears on your enquiry forms and beside each enquiry it fits. You can also send it to people who agreed to get offers.
      </p>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <Card>
          <h2 className="mb-2 text-lg font-bold">Your offers</h2>
          {list.length === 0 && <p className="text-stone-600">No offers yet.</p>}
          <ul className="divide-y divide-stone-200">
            {list.map(({ offer, branch, course, people }) => {
              const state = offerState(offer, date);
              return (
                <li key={offer.id} className="py-3">
                  <Link href={`/i/${slug}/offers/${offer.id}`} className="font-medium underline">{offer.name}</Link>{" "}
                  <Badge muted={state !== "Open"}>{state}</Badge>
                  <p className="text-sm text-stone-600">
                    {course ?? "All courses"}, {branch ?? "all branches"}. {formatDay(offer.startsOn)} to {formatDay(offer.endsOn)}
                    {people > 0 && `. Sent to ${people === 1 ? "1 person" : `${people} people`}`}
                  </p>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-4 text-lg font-bold">Make an offer</h2>
          {branchList.length === 0 ? (
            <Notice tone="info">Add a branch first.</Notice>
          ) : (
            <ActionForm action={createOffer.bind(null, slug)} submit="Make offer">
              <OfferFields date={date} />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormSelect label="Branch" name="branchId" defaultValue={isOwner ? "" : branchList[0].id}>
                  {isOwner && <option value="">All branches</option>}
                  {branchList.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </FormSelect>
                <FormSelect label="Course" name="courseId" defaultValue="">
                  <option value="">All courses</option>
                  {courseList.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                </FormSelect>
              </div>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
