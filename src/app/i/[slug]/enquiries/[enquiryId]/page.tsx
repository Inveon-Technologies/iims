import type { Metadata } from "next";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect, FormTextArea } from "@/components/action-form";
import { EnquiryFields } from "@/components/enquiry-fields";
import { Badge, Button, ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, branches, courses, enquiries, enquiryCallLog, offers } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { loadChoices } from "@/lib/choices";
import { outcomeLabels, sourceLabels, staffOffersLabel, statusLabels } from "@/lib/enquiries";
import { fitsEnquiry, isOpenOffer } from "@/lib/offers";
import { formatDay, today } from "@/lib/teaching";
import { recordCall, reopenEnquiry, updateEnquiry } from "../actions";

export const metadata: Metadata = { title: "Enquiry" };

export default async function EnquiryPage({ params }: PageProps<"/i/[slug]/enquiries/[enquiryId]">) {
  const { slug, enquiryId } = await params;
  const access = await requireArea(slug, "enquiries");
  const { user, institute } = access;
  requireId(enquiryId);
  const { date } = today(institute.timezone);
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ enquiry: enquiries, branch: branches.name, course: courses })
      .from(enquiries)
      .innerJoin(branches, eq(branches.id, enquiries.branchId))
      .leftJoin(courses, eq(courses.id, enquiries.courseId))
      .where(and(eq(enquiries.id, enquiryId), eq(enquiries.instituteId, institute.id)));
    if (!found) return null;
    return {
      ...found,
      calls: await tx
        .select()
        .from(enquiryCallLog)
        .where(eq(enquiryCallLog.enquiryId, enquiryId))
        .orderBy(desc(enquiryCallLog.createdAt)),
      samePhone: await tx
        .select({ id: enquiries.id, name: enquiries.name, status: enquiries.status })
        .from(enquiries)
        .where(
          and(
            eq(enquiries.instituteId, institute.id),
            eq(enquiries.phoneKey, found.enquiry.phoneKey ?? ""),
            ne(enquiries.id, enquiryId),
          ),
        )
        .limit(5),
      admission: (
        await tx
          .select({ id: admissions.id, admissionNo: admissions.admissionNo })
          .from(admissions)
          .where(eq(admissions.enquiryId, enquiryId))
      )[0],
      courseList: (await loadChoices(tx, access)).courseList,
      offerList: await tx
        .select({ id: offers.id, name: offers.name, endsOn: offers.endsOn })
        .from(offers)
        .where(and(eq(offers.instituteId, institute.id), isOpenOffer(date), fitsEnquiry(found.enquiry)))
        .orderBy(asc(offers.endsOn)),
    };
  });
  if (!data) notFound();
  const { enquiry, branch, course, calls, samePhone, admission, offerList } = data;
  // A closed course stays in the list for the enquiry that already has it.
  const courseList =
    course && !data.courseList.some((entry) => entry.id === course.id) ? [...data.courseList, course] : data.courseList;
  const base = `/i/${slug}`;
  const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: institute.timezone });

  return (
    <>
      <PageTitle title={enquiry.name}>
        {enquiry.status === "open" && access.canIn("admissions", enquiry.branchId) && (
          <ButtonLink href={`${base}/admissions/new?enquiry=${enquiry.id}`}>Admit as a student</ButtonLink>
        )}
      </PageTitle>
      {samePhone.length > 0 && (
        <div className="mb-6">
          <Notice tone="info">
            The same phone number is on{" "}
            {samePhone.map((other, index) => (
              <span key={other.id}>
                {index > 0 && ", "}
                <Link href={`${base}/enquiries/${other.id}`} className="underline">
                  {other.name} ({statusLabels[other.status].toLowerCase()})
                </Link>
              </span>
            ))}
            .
          </Notice>
        </div>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card className="space-y-2">
            <p>
              <Badge muted={enquiry.status !== "open"}>{statusLabels[enquiry.status]}</Badge>
            </p>
            <p>
              <a href={`tel:${enquiry.phone.replace(/[^+\d]/g, "")}`} className="inline-flex min-h-11 items-center text-lg font-medium text-teal-800 underline">
                {enquiry.phone}
              </a>
            </p>
            {enquiry.email && <p className="break-all">{enquiry.email}</p>}
            <p>{course?.name ?? "No course chosen"}, {branch}</p>
            {enquiry.message && <p className="whitespace-pre-line text-stone-700">{enquiry.message}</p>}
            <p className="text-sm text-stone-600">
              {sourceLabels[enquiry.source]}, {time.format(enquiry.createdAt)}
            </p>
            {admission && (
              <p>
                <Link href={`${base}/admissions/${admission.id}`} className="text-teal-800 underline">
                  Open admission {admission.admissionNo}
                </Link>
              </p>
            )}
            {enquiry.status === "lost" && (
              <form action={reopenEnquiry.bind(null, slug, enquiry.id)}>
                <Button variant="secondary">Reopen enquiry</Button>
              </form>
            )}
          </Card>
          {enquiry.status === "open" && offerList.length > 0 && (
            <Card>
              <h2 className="mb-1 text-lg font-bold">Offers to mention</h2>
              <p className="text-sm text-stone-600">
                {enquiry.offersOk ? "Agreed to get offers by message." : "Has not agreed to get offers by message, so tell them on the call."}
              </p>
              <ul className="mt-2 divide-y divide-stone-200">
                {offerList.map((offer) => (
                  <li key={offer.id} className="py-2">
                    <Link href={`${base}/offers/${offer.id}`} className="font-medium underline">{offer.name}</Link>
                    <p className="text-sm text-stone-600">Until {formatDay(offer.endsOn)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {enquiry.status === "open" && (
            <Card>
              <details className="-my-2.5">
                <summary className="cursor-pointer py-2.5 font-semibold">Correct the details</summary>
                <div className="mt-2">
                  <ActionForm action={updateEnquiry.bind(null, slug, enquiry.id)} submit="Save details">
                    <EnquiryFields courses={courseList} enquiry={enquiry} messageLabel="Notes" offersLabel={staffOffersLabel} />
                  </ActionForm>
                </div>
              </details>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          {enquiry.status === "open" && (
            <Card>
              <h2 className="mb-1 text-lg font-bold">Record a call</h2>
              <p className="mb-4 text-sm text-stone-600">
                {enquiry.nextCallOn ? `Next call: ${formatDay(enquiry.nextCallOn)}` : "No call planned"}
              </p>
              <ActionForm action={recordCall.bind(null, slug, enquiry.id)} submit="Save call">
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormSelect label="What happened?" name="outcome" required defaultValue="interested">
                    {Object.entries(outcomeLabels).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </FormSelect>
                  <FormField
                    label="Next call on"
                    name="nextCallOn"
                    type="date"
                    min={date}
                    hint="Not needed if they are not interested"
                  />
                </div>
                <FormTextArea label="Notes" name="note" maxLength={1000} rows={3} />
              </ActionForm>
            </Card>
          )}
          <Card>
            <h2 className="mb-2 text-lg font-bold">Calls</h2>
            {calls.length === 0 && <p className="text-stone-600">No calls yet.</p>}
            <ol className="divide-y divide-stone-200">
              {calls.map((call) => (
                <li key={call.id} className="py-3">
                  <p className="font-medium">{outcomeLabels[call.outcome]}</p>
                  {call.note && <p className="whitespace-pre-line">{call.note}</p>}
                  <p className="text-sm text-stone-600">
                    {call.caller}, {time.format(call.createdAt)}
                    {call.nextCallOn && `. Next call ${formatDay(call.nextCallOn)}`}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
