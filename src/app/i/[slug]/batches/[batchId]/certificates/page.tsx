import type { Metadata } from "next";
import { and, asc, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, RowForm } from "@/components/action-form";
import { Badge, ButtonLink, Card, PageTitle, Progress } from "@/components/ui";
import { asUser } from "@/db";
import { batches, batchRoster, certificates, courses } from "@/db/schema";
import { requireId, requireManager } from "@/lib/access";
import { formatDay, loadProgress } from "@/lib/teaching";
import { cancelCertificate, giveCertificates } from "./actions";

export const metadata: Metadata = { title: "Certificates" };

export default async function CertificatesPage({ params }: PageProps<"/i/[slug]/batches/[batchId]/certificates">) {
  const { slug, batchId } = await params;
  const { user, institute, canManageBranch } = await requireManager(slug);
  requireId(batchId);
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ batch: batches, course: courses.name })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
    return found && {
      ...found,
      progress: (await loadProgress(tx, institute.id)).get(batchId),
      students: await tx
        .select({ id: batchRoster.membershipId, name: batchRoster.name })
        .from(batchRoster)
        .where(and(eq(batchRoster.batchId, batchId), eq(batchRoster.role, "student")))
        .orderBy(asc(batchRoster.name)),
      given: await tx.select().from(certificates).where(eq(certificates.batchId, batchId)).orderBy(desc(certificates.number)),
    };
  });
  if (!data || !canManageBranch(data.batch.branchId)) notFound();
  const has = new Set(data.given.filter((certificate) => !certificate.cancelledAt).map((certificate) => certificate.membershipId));
  const without = data.students.filter((student) => !has.has(student.id));
  return (
    <>
      <PageTitle title={`Certificates for ${data.batch.name}`}>
        <ButtonLink href={`/i/${slug}/batches/${batchId}`} variant="secondary">Back to the batch</ButtonLink>
      </PageTitle>
      <Card className="space-y-4">
        <div>
          <h2 className="text-lg font-bold">{data.course}</h2>
          <Progress {...(data.progress ?? { done: 0, total: 0 })} />
        </div>
        {without.length === 0 ? (
          <p>{data.students.length === 0 ? "No students in this batch yet." : "Everyone in this batch has a certificate."}</p>
        ) : (
          <ActionForm action={giveCertificates.bind(null, slug, batchId)} submit="Give certificates">
            <fieldset>
              <legend className="text-sm font-medium">Who finished the course?</legend>
              {without.map((student) => (
                <label key={student.id} className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" name="student" value={student.id} className="size-5 accent-teal-700" />
                  {student.name}
                </label>
              ))}
            </fieldset>
            <p className="text-sm text-stone-600">Names cannot be changed later. Check the spelling before you give it.</p>
          </ActionForm>
        )}
      </Card>
      {data.given.length > 0 && (
        <Card className="mt-6">
          <h2 className="text-lg font-bold">Given</h2>
          <ul className="divide-y divide-stone-200">
            {data.given.map((certificate) => (
              <li key={certificate.id} className="flex flex-wrap items-center justify-between gap-x-6 py-2">
                <div>
                  <Link href={`/certificate/${certificate.code}`} className="text-teal-800 underline">{certificate.name}</Link>{" "}
                  {certificate.cancelledAt && <Badge tone="alert">Cancelled</Badge>}
                  <p className="text-sm text-stone-600">{certificate.number}, {formatDay(certificate.issuedOn)}</p>
                </div>
                {!certificate.cancelledAt && (
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm text-teal-800">Cancel</summary>
                    <p className="max-w-xs text-sm">Anyone who opens it will see that it is not valid. This cannot be undone.</p>
                    <RowForm action={cancelCertificate.bind(null, slug, certificate.id)} submit="Cancel it" label={`Cancel the certificate of ${certificate.name}`} />
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
