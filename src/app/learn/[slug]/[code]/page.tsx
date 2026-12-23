import type { Metadata } from "next";
import { eq, and } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormCheckbox, FormField } from "@/components/action-form";
import { PublicShell } from "@/components/public-shell";
import { ButtonLink, Card } from "@/components/ui";
import { asUser } from "@/db";
import { batchMembers } from "@/db/schema";
import { getUser } from "@/lib/access";
import { inApp } from "@/lib/in-app";
import { findShop, type CourseOnSale } from "@/lib/course-shop";
import { formatMoney } from "@/lib/money";
import { formatDay, formatDays, formatTimes } from "@/lib/teaching";
import { buyCourse } from "./actions";

type Props = PageProps<"/learn/[slug]/[code]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, code } = await params;
  const shop = await findShop(slug, code);
  const [course] = shop?.courses ?? [];
  return { title: course ? `${course.course} at ${shop!.institute_name}` : "Course not found", description: course?.description ?? undefined };
}

export default async function CourseForSalePage({ params }: Props) {
  const { slug, code } = await params;
  const shop = await findShop(slug, code);
  const [course] = shop?.courses ?? [];
  if (!shop || !course) notFound();
  const user = await getUser();
  // Apple and Google ask that courses are not sold in the app.
  const isApp = await inApp();
  const isStudent = !!user && (await asUser(user.id, (tx) =>
    tx.select({ id: batchMembers.id }).from(batchMembers).where(and(eq(batchMembers.batchId, course.batch_id), eq(batchMembers.isActive, true))).limit(1),
  )).length > 0;

  return (
    <PublicShell form={{ ...shop, branch_name: course.branch }} title={course.course}>
      <div className="space-y-6">
        <Card>
          <p className="text-3xl font-bold tabular-nums">{formatMoney(course.price)}</p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-stone-600">Classes</dt>
            <dd>{formatDays(course.weekdays)}, {formatTimes({ startsAt: course.starts_at, endsAt: course.ends_at })}</dd>
            <dt className="text-stone-600">Dates</dt>
            <dd>From {formatDay(course.starts_on)}{course.ends_on && ` to ${formatDay(course.ends_on)}`}</dd>
            <dt className="text-stone-600">Place</dt>
            <dd>{course.online ? "Online" : course.branch}</dd>
            {course.left !== null && course.left > 0 && course.left <= 10 && (
              <><dt className="text-stone-600">Places left</dt><dd>{course.left}</dd></>
            )}
          </dl>
        </Card>
        {(course.details ?? course.description) && <p className="break-words whitespace-pre-line">{course.details ?? course.description}</p>}
        <Syllabus subjects={course.subjects} />
        <Card>
          <h2 className="mb-3 text-lg font-bold">Join this course</h2>
          {isStudent ? (
            <>
              <p className="mb-4">You are already in this course.</p>
              <ButtonLink href={`/i/${slug}/batches/${course.batch_id}`}>Open the course</ButtonLink>
            </>
          ) : course.left === 0 ? (
            <p>This course is full.{shop.phone && ` Call us on ${shop.phone} to hear about the next one.`}</p>
          ) : isApp ? (
            <p>Courses cannot be bought in the app.</p>
          ) : (
            <Buy slug={slug} code={code} price={course.price} takesMoney={shop.takes_money} phone={shop.phone} name={user?.name} />
          )}
        </Card>
      </div>
    </PublicShell>
  );
}

/** The only place on the public pages where someone can start a payment. */
function Buy({ slug, code, price, takesMoney, phone, name }: { slug: string; code: string; price: number; takesMoney: boolean; phone: string | null; name?: string }) {
  if (name === undefined) {
    const next = encodeURIComponent(`/learn/${slug}/${code}`);
    return (
      <>
        <p className="mb-4">Create an account first. You use it later to open your classes, notes and tests.</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/sign-up?next=${next}`}>Create an account</ButtonLink>
          <ButtonLink href={`/sign-in?next=${next}`} variant="secondary">I have an account</ButtonLink>
        </div>
      </>
    );
  }
  return (
    <>
      {!takesMoney && <p className="mb-4">Online payment is not open yet.{phone && ` Call us on ${phone} to join.`}</p>}
      <ActionForm action={buyCourse.bind(null, slug, code)} submit={`Pay ${formatMoney(price)}`}>
        <FormField label="Name of the student" name="name" required maxLength={120} defaultValue={name} />
        <FormField label="Phone" name="phone" type="tel" required autoComplete="tel" />
        <FormCheckbox label="I am 18 or older, or my parent agrees to this purchase and to the use of these details for the course." name="agree" />
        <p className="text-sm text-stone-600">You pay on the page of Razorpay by UPI, card or net banking. Your course opens right after.</p>
      </ActionForm>
    </>
  );
}

function Syllabus({ subjects }: { subjects: CourseOnSale["subjects"] }) {
  if (subjects.length === 0) return null;
  return (
    <section>
      <h2 className="mb-3 text-lg font-bold">What you learn</h2>
      <div className="space-y-3">
        {subjects.map((subject, index) => (
          <Card key={index}>
            <h3 className="font-semibold">{subject.name}</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {subject.chapters.map((chapter, place) => (
                <li key={place}>{chapter.name}{chapter.topics > 0 && <span className="text-sm text-stone-600"> ({chapter.topics === 1 ? "1 topic" : `${chapter.topics} topics`})</span>}</li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </section>
  );
}
