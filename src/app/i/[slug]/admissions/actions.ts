"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db";
import type { Transaction } from "@/db/as-user";
import { admissions, batchMembers, branches, enquiries, memberDirectory } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { admissionForm, formValues, invalid, studentForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";
import { today } from "@/lib/teaching";
import { createInvitation, mailInvitation } from "@/lib/send-invitation";
import { isUnder18 } from "@/lib/waiting-students";

const taken: Parameters<typeof rejected>[2] = {
  admissions_batch_fkey: ["batchId", "Choose a batch of this course and branch."],
  admissions_enquiry_id_key: ["name", "This enquiry has already been admitted."],
};
const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

type Problem = { field: string; message: string };

/** Someone who already has a login in this branch, or why their email cannot be used. */
async function findStudent(tx: Transaction, branchId: string, email: string): Promise<string | Problem | null> {
  const [member] = await tx
    .select({ id: memberDirectory.id, role: memberDirectory.role, status: memberDirectory.status })
    .from(memberDirectory)
    .where(and(eq(memberDirectory.branchId, branchId), eq(memberDirectory.email, email)));
  if (!member) return null;
  if (member.role !== "student") return { field: "email", message: "This email belongs to a staff member of the branch." };
  if (member.status !== "active") {
    return { field: "email", message: "This student's access is stopped. Restore it on the People page first." };
  }
  return member.id;
}

export async function admitStudent(
  slug: string,
  enquiryId: string | null,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "admissions");
  const values = formValues(form);
  const parsed = admissionForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const branch = z.uuid("Choose a branch.").safeParse(values.branchId);
  if (!branch.success) return { error: "Choose a branch.", values };
  const branchId = branch.data;
  const { email, batchId } = parsed.data;

  let result: { id: string; token?: string; branch?: string } | Problem;
  try {
    result = await asUser(user.id, async (tx) => {
      const student = email ? await findStudent(tx, branchId, email) : null;
      if (student && typeof student === "object") return student;
      const [{ id }] = await tx
        .insert(admissions)
        .values({ ...parsed.data, branchId, enquiryId, membershipId: student, instituteId: institute.id })
        .returning({ id: admissions.id });
      if (enquiryId) {
        await tx
          .update(enquiries)
          .set({ status: "admitted", nextCallOn: null, updatedAt: new Date() })
          .where(and(eq(enquiries.id, enquiryId), eq(enquiries.instituteId, institute.id)));
      }
      if (student && batchId) {
        await tx
          .insert(batchMembers)
          .values({ instituteId: institute.id, branchId, batchId, membershipId: student })
          .onConflictDoUpdate({
            target: [batchMembers.batchId, batchMembers.membershipId],
            set: { isActive: true, updatedAt: new Date() },
          });
      }
      if (student || !email) return { id };
      // They are invited once the consent is written down.
      if (isUnder18(parsed.data.birthDate, today(institute.timezone).date) && !parsed.data.consentOn) return { id };
      // Joining with this invitation connects the login to the admission and fills the batch.
      const token = await createInvitation(tx, {
        instituteId: institute.id, branchId, email, role: "student", invitedBy: user.id,
      });
      const [row] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, branchId));
      return { id, token, branch: row.name };
    });
  } catch (error) {
    return rejected(error, values, taken);
  }
  if ("field" in result) {
    return { error: "Check the highlighted fields.", fields: { [result.field]: result.message }, values };
  }
  if (result.token && email) {
    await mailInvitation({
      token: result.token, email, role: "student", sender: user.name, institute: institute.name, branch: result.branch!,
    });
  }
  refresh(slug);
  redirect(`/i/${slug}/admissions/${result.id}`);
}

export async function updateAdmission(
  slug: string,
  admissionId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "admissions");
  const values = formValues(form);
  const parsed = studentForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  await asUser(user.id, async (tx) => {
    const mine = and(eq(admissions.id, admissionId), eq(admissions.instituteId, institute.id));
    const [current] = await tx
      .select({ email: admissions.email, membershipId: admissions.membershipId })
      .from(admissions)
      .where(mine);
    if (!current) return;
    // Once the student has joined, the email is their sign-in and stays as it is.
    const email = current.membershipId ? current.email : parsed.data.email;
    await tx.update(admissions).set({ ...parsed.data, email, updatedAt: new Date() }).where(mine);
  });
  refresh(slug);
  return { success: "Details saved." };
}

/** Sends the invitation again, or for the first time when the email was added later. */
export async function inviteStudent(slug: string, admissionId: string): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "admissions");
  let result: { token: string; email: string; branch: string } | string;
  try {
    result = await asUser(user.id, async (tx) => {
      const [admission] = await tx
        .select({
          branchId: admissions.branchId, email: admissions.email, batchId: admissions.batchId, branch: branches.name,
          membershipId: admissions.membershipId,
        })
        .from(admissions)
        .innerJoin(branches, eq(branches.id, admissions.branchId))
        .where(and(eq(admissions.id, admissionId), eq(admissions.instituteId, institute.id)));
      if (!admission?.email) return "Add the student's email first.";
      if (admission.membershipId) return "This student has already joined.";
      const { branchId, email, branch, batchId } = admission;
      const student = await findStudent(tx, branchId, email);
      if (student && typeof student === "object") return student.message;
      if (student) {
        await tx.update(admissions).set({ membershipId: student, updatedAt: new Date() }).where(eq(admissions.id, admissionId));
        if (batchId) {
          await tx
            .insert(batchMembers)
            .values({ instituteId: institute.id, branchId, batchId, membershipId: student })
            .onConflictDoNothing();
        }
        return "connected";
      }
      const token = await createInvitation(tx, {
        instituteId: institute.id, branchId, email, role: "student", invitedBy: user.id,
      });
      return { token, email, branch };
    });
  } catch (error) {
    return rejected(error, {});
  }
  refresh(slug);
  if (result === "connected") return { success: "This student already has a login. It is now connected." };
  if (typeof result === "string") return { error: result };
  return mailInvitation({ ...result, role: "student", sender: user.name, institute: institute.name });
}

/** For someone without a login. Marking them as left makes room in the institute's plan. */
export async function setLeft(slug: string, admissionId: string, left: boolean): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "admissions");
  requireId(admissionId);
  try {
    await asUser(user.id, (tx) =>
      tx
        .update(admissions)
        .set({ leftOn: left ? today(institute.timezone).date : null, updatedAt: new Date() })
        .where(and(eq(admissions.id, admissionId), eq(admissions.instituteId, institute.id), isNull(admissions.membershipId))),
    );
  } catch (error) {
    return rejected(error, {});
  }
  refresh(slug);
  return {};
}
