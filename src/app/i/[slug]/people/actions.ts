"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { branches, invitations, memberDirectory, memberships } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { env } from "@/lib/env";
import { formValues, invalid, invitationForm, type FormState } from "@/lib/forms";
import { createInvitationToken, hashInvitationToken, INVITATION_DAYS } from "@/lib/invitations";
import { sendMail } from "@/lib/mail";
import { roleLabels } from "@/lib/roles";

const PERMISSION_DENIED = "42501";

export async function invitePerson(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  const values = formValues(form);
  const parsed = invitationForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { email, role, branchId } = parsed.data;
  const token = createInvitationToken();

  let outcome: "sent" | "already_member";
  let branchName = "";
  try {
    outcome = await asUser(user.id, async (tx) => {
      const [member] = await tx
        .select({ id: memberDirectory.id })
        .from(memberDirectory)
        .where(and(eq(memberDirectory.branchId, branchId), eq(memberDirectory.email, email)));
      if (member) return "already_member";

      const [branch] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, branchId));
      branchName = branch?.name ?? "";
      // A new invitation replaces an earlier one that is still open.
      await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.branchId, branchId),
            eq(invitations.email, email),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        );
      await tx.insert(invitations).values({
        instituteId: institute.id,
        branchId,
        email,
        role,
        tokenHash: hashInvitationToken(token),
        invitedBy: user.id,
        expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
      });
      return "sent";
    });
  } catch (error) {
    const problem = databaseError(error);
    if (problem?.code === PERMISSION_DENIED) {
      return { error: "You cannot invite this role to this branch.", values };
    }
    if (problem?.constraint === "invitations_one_open_idx") {
      return { error: "Someone else has just invited this person.", values };
    }
    throw error;
  }
  if (outcome === "already_member") {
    return { error: "This person is already in this branch.", values };
  }

  const link = `${env().APP_URL}/invite/${token}`;
  revalidatePath(`/i/${slug}`, "layout");
  try {
    await sendMail({
      to: email,
      subject: `${institute.name} has invited you`,
      lines: [
        `${user.name} has invited you to join ${institute.name} (${branchName}) as a ${roleLabels[role].toLowerCase()}.`,
        `The invitation works for ${INVITATION_DAYS} days, and only for this email address.`,
      ],
      action: { label: "Accept invitation", url: link },
    });
  } catch (error) {
    console.error(JSON.stringify({ level: "error", message: "Invitation email failed", cause: String(error) }));
    return { success: `We could not email ${email}. Send them this link yourself:`, link };
  }
  return { success: `Invitation sent to ${email}. You can also share this link with them:`, link };
}

export async function cancelInvitation(slug: string, invitationId: string) {
  const { user, institute } = await requireManager(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invitations.id, invitationId),
          eq(invitations.instituteId, institute.id),
          isNull(invitations.revokedAt),
        ),
      ),
  );
  revalidatePath(`/i/${slug}`, "layout");
}

export async function setMemberStatus(slug: string, membershipId: string, status: "active" | "suspended") {
  const { user, institute } = await requireManager(slug);
  await asUser(user.id, (tx) =>
    tx
      .update(memberships)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(memberships.id, membershipId), eq(memberships.instituteId, institute.id))),
  );
  revalidatePath(`/i/${slug}`, "layout");
}
