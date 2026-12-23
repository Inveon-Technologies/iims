"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { branches, invitations, memberDirectory, memberships } from "@/db/schema";
import { requireId, requireManager } from "@/lib/access";
import { formValues, invalid, areaList, invitationForm, type FormState } from "@/lib/forms";
import { rejected } from "@/lib/rejected";
import { createInvitation, mailInvitation } from "@/lib/send-invitation";

const PERMISSION_DENIED = "42501";

export async function invitePerson(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  const areas = form.getAll("areas").map(String);
  const values = { ...formValues(form), areas: areas.join() };
  const parsed = invitationForm.safeParse({ ...values, areas });
  if (!parsed.success) return invalid(parsed.error, values);
  const { email, role, branchId } = parsed.data;

  let sent: { token: string; branch: string } | null;
  try {
    sent = await asUser(user.id, async (tx) => {
      const [member] = await tx
        .select({ id: memberDirectory.id })
        .from(memberDirectory)
        .where(and(
            eq(memberDirectory.instituteId, institute.id), eq(memberDirectory.email, email),
            branchId ? eq(memberDirectory.branchId, branchId) : isNull(memberDirectory.branchId),
          ));
      if (member) return null;
      const [branch] = branchId ? await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, branchId)) : [];
      const token = await createInvitation(tx, { instituteId: institute.id, branchId, email, role, areas: parsed.data.areas, invitedBy: user.id });
      return { token, branch: branch?.name ?? "" };
    });
  } catch (error) {
    const problem = databaseError(error);
    if (problem?.code === PERMISSION_DENIED) {
      return { error: "You cannot invite this role to this branch.", values };
    }
    if (problem?.constraint === "invitations_one_open_idx") {
      return { error: "Someone else has just invited this person.", values };
    }
    return rejected(error, values);
  }
  if (!sent) return { error: branchId ? "This person is already in this branch." : "This person already works for the whole institute.", values };

  revalidatePath(`/i/${slug}`, "layout");
  return mailInvitation({ ...sent, email, role, sender: user.name, institute: institute.name });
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

export async function setMemberStatus(slug: string, membershipId: string, status: "active" | "suspended"): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  try {
    await asUser(user.id, (tx) =>
      tx
        .update(memberships)
        .set({ status, updatedAt: new Date() })
        .where(and(eq(memberships.id, membershipId), eq(memberships.instituteId, institute.id))),
    );
  } catch (error) {
    return rejected(error, {});
  }
  revalidatePath(`/i/${slug}`, "layout");
  return {};
}

/** What a team member may do, or what a teacher does beside teaching. */
export async function setAreas(slug: string, membershipId: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireManager(slug);
  requireId(membershipId);
  const parsed = areaList.safeParse(form.getAll("areas"));
  if (!parsed.success) return { error: "Choose from the list." };
  try {
    await asUser(user.id, (tx) =>
      tx
        .update(memberships)
        .set({ areas: parsed.data, updatedAt: new Date() })
        .where(and(eq(memberships.id, membershipId), eq(memberships.instituteId, institute.id))),
    );
  } catch (error) {
    return rejected(error, { areas: "" }, { memberships_areas_check: ["areas", "Choose at least one, or stop their access."] });
  }
  revalidatePath(`/i/${slug}`, "layout");
  return { success: "Saved." };
}
