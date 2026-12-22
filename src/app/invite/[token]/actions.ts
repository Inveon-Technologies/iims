"use server";

import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { requireUser } from "@/lib/access";
import type { FormState } from "@/lib/forms";
import { hashInvitationToken } from "@/lib/invitations";

const problems: Record<string, string> = {
  invitation_not_open: "This invitation can no longer be used. Ask your institute to send a new one.",
  invitation_wrong_person: "This invitation is for a different email address.",
  already_member: "You are already in this branch. If you cannot open it, contact your institute.",
};

export async function acceptInvitation(token: string): Promise<FormState> {
  const user = await requireUser();
  let slug: string;
  try {
    const { rows } = await asUser(user.id, (tx) =>
      tx.execute<{ slug: string }>(sql`select accept_invitation(${hashInvitationToken(token)}) as slug`),
    );
    slug = rows[0].slug;
  } catch (error) {
    const message = problems[databaseError(error)?.message ?? ""];
    if (!message) throw error;
    return { error: message };
  }
  redirect(`/i/${slug}`);
}
