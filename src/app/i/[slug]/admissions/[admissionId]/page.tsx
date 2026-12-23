import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { StudentFields } from "@/components/student-fields";
import { ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, batches, branches, courses } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { loadFees } from "@/lib/fees";
import { formatMoney } from "@/lib/money";
import { formatDay } from "@/lib/teaching";
import { needsConsent } from "@/lib/waiting-students";
import { inviteStudent, setLeft, updateAdmission } from "../actions";

export const metadata: Metadata = { title: "Admission" };

export default async function AdmissionPage({ params }: PageProps<"/i/[slug]/admissions/[admissionId]">) {
  const { slug, admissionId } = await params;
  const { user, institute, canIn, canManagePeople } = await requireArea(slug, "admissions");
  requireId(admissionId);
  const { found, fees } = await asUser(user.id, async (tx) => ({
    fees: await loadFees(tx, admissionId),
    found: (await tx
      .select({ admission: admissions, course: courses.name, branch: branches.name, batch: batches.name, consentMissing: needsConsent })
      .from(admissions)
      .innerJoin(courses, eq(courses.id, admissions.courseId))
      .innerJoin(branches, eq(branches.id, admissions.branchId))
      .leftJoin(batches, eq(batches.id, admissions.batchId))
      .where(and(eq(admissions.id, admissionId), eq(admissions.instituteId, institute.id))))[0],
  }));
  if (!found) notFound();
  const { admission, course, branch, batch, consentMissing } = found;
  const joined = admission.membershipId !== null;

  const facts: [string, React.ReactNode][] = [
    ["Admission number", admission.admissionNo],
    ["Course", course],
    ["Branch", branch],
    [
      "First batch",
      admission.batchId ? (
        <Link href={`/i/${slug}/batches/${admission.batchId}`} className="underline">{batch}</Link>
      ) : (
        "Not chosen"
      ),
    ],
    ["Admitted on", formatDay(admission.admittedOn)],
    ...(admission.consentOn
      ? [["Consent of a parent", `${admission.consentBy}, ${admission.consentHow}, ${formatDay(admission.consentOn)}`] satisfies [string, string]]
      : []),
  ];

  return (
    <>
      <PageTitle title={admission.name} />
      {consentMissing && (
        <div className="mb-6">
          <Notice tone="info">
            This student is under 18 and no parent has agreed yet. Write down under Details who agreed and how.
            {!joined && " Until then the student cannot be invited to sign in."}
          </Notice>
        </div>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[2fr_3fr]">
        <div className="space-y-6">
          <Card>
            <dl className="space-y-3">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-stone-600">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {canIn("fees", admission.branchId) && <Card>
            <h2 className="mb-2 text-lg font-bold">Fees</h2>
            <p className="mb-4 text-stone-700">
              {!fees
                ? "No fees are set for this student yet."
                : fees.balance === 0
                  ? `All ${formatMoney(fees.net)} is paid.`
                  : `${formatMoney(fees.balance)} of ${formatMoney(fees.net)} is still to pay.`}
            </p>
            <ButtonLink href={`/i/${slug}/admissions/${admission.id}/fees`} variant={fees ? "secondary" : "primary"}>
              {fees ? "Fees and payments" : "Set the fees"}
            </ButtonLink>
          </Card>}
          <Card>
            <h2 className="mb-2 text-lg font-bold">Student login</h2>
            {joined ? (
              <p>The student has joined and can sign in. If they leave, {canManagePeople ? "stop their access on the People page" : "ask the branch admin to stop their access"}.</p>
            ) : admission.leftOn ? (
              <p>The student left on {formatDay(admission.leftOn)}. They get no reminders and do not count in your plan.</p>
            ) : consentMissing ? (
              <p className="text-stone-700">The invitation can be sent once the consent of a parent is saved.</p>
            ) : admission.email ? (
              <>
                <p className="mb-4 text-stone-700">
                  Waiting for {admission.email} to accept the invitation. They appear in batch lists after they join.
                </p>
                <ActionForm action={inviteStudent.bind(null, slug, admission.id)} submit="Send invitation" />
              </>
            ) : (
              <p className="text-stone-700">
                Add an email below to invite the student. Until they join, they cannot sign in and do not appear in batch
                lists.
              </p>
            )}
            {!joined && (
              <div className="mt-4 border-t border-stone-200 pt-4">
                <ActionForm
                  key={admission.leftOn}
                  action={setLeft.bind(null, slug, admission.id, !admission.leftOn)}
                  variant="secondary" submit={admission.leftOn ? "The student is back" : "Mark as left"}
                />
              </div>
            )}
          </Card>
        </div>
        <Card>
          <h2 className="mb-4 text-lg font-bold">Details</h2>
          <ActionForm action={updateAdmission.bind(null, slug, admission.id)} submit="Save details">
            <StudentFields student={admission} emailLocked={joined} />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
