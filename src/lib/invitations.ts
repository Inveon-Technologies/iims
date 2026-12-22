import { createHash, randomBytes } from "node:crypto";

export const INVITATION_DAYS = 7;

export const createInvitationToken = () => randomBytes(32).toString("base64url");
export const hashInvitationToken = (token: string) => createHash("sha256").update(token).digest("hex");
