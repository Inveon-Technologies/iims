import "server-only";
import { sql } from "drizzle-orm";
import { databases } from "@/db";
import type { MemberRole } from "@/db/schema";
import { hashInvitationToken } from "./invitations";

type Invitation = {
  instituteName: string;
  branchName: string | null;
  role: MemberRole;
  email: string;
  state: "open" | "accepted" | "revoked" | "expired";
};

/** Works before sign-in, because holding the secret link is what gives access to these details. */
export async function findInvitation(token: string): Promise<Invitation | undefined> {
  const { rows } = await databases().app.execute<Invitation>(sql`
    select institute_name as "instituteName", branch_name as "branchName", role, email, state
    from get_invitation(${hashInvitationToken(token)})`);
  return rows[0];
}
