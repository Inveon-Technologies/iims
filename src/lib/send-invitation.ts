import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { invitations, type MemberRole, type StaffArea } from "@/db/schema";
import { env } from "./env";
import type { FormState } from "./forms";
import { createInvitationToken, hashInvitationToken, INVITATION_DAYS } from "./invitations";
import { sendMail } from "./mail";
import { roleLabels } from "./roles";

type NewInvitation = { instituteId: string; branchId: string | null; email: string; role: MemberRole; areas?: StaffArea[]; invitedBy: string };

/** Saves an invitation in place of any earlier open one, and returns its secret token. */
export async function createInvitation(tx: Transaction, invitation: NewInvitation) {
  await tx
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invitations.instituteId, invitation.instituteId),
        invitation.branchId ? eq(invitations.branchId, invitation.branchId) : isNull(invitations.branchId),
        eq(invitations.email, invitation.email),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
      ),
    );
  const token = createInvitationToken();
  await tx.insert(invitations).values({
    ...invitation,
    tokenHash: hashInvitationToken(token),
    expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
  });
  return token;
}

/** Emails the link, and also returns it so that staff can share it another way. */
export async function mailInvitation(details: {
  token: string;
  email: string;
  role: MemberRole;
  sender: string;
  institute: string;
  branch: string;
}): Promise<FormState> {
  const { token, email, role, sender, institute, branch } = details;
  const link = `${env().APP_URL}/invite/${token}`;
  try {
    await sendMail({
      to: email,
      subject: `${institute} has invited you`,
      lines: [
        `${sender} has invited you to join ${institute}${branch && ` (${branch})`} as a ${roleLabels[role].toLowerCase()}.`,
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
