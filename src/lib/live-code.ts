import { createHmac, timingSafeEqual } from "node:crypto";

/** What a QR code belongs to: one class, or the door of one branch. */
export type Place = { kind: "class" | "branch"; id: string };

/** How long one code stays on the screen. */
export const STEP_MS = 10_000;
// A code still works for two steps after it has gone, for slow cameras and connections.
const GRACE_STEPS = 2;
/** How long someone has to take the selfie after scanning. */
const TICKET_MS = 3 * 60_000;

const sign = (secret: string, ...parts: (string | number)[]) =>
  createHmac("sha256", secret).update(JSON.stringify(parts)).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const codeAt = (secret: string, place: Place, step: number) => sign(secret, "code", place.kind, place.id, step).slice(0, 16);

/** The code on the screen now. Nothing is stored: it follows from the secret and the clock. */
export const currentCode = (secret: string, place: Place, now = Date.now()) =>
  codeAt(secret, place, Math.floor(now / STEP_MS));

export function isCurrentCode(secret: string, place: Place, code: string, now = Date.now()) {
  const step = Math.floor(now / STEP_MS);
  return Array.from({ length: GRACE_STEPS + 1 }, (_, back) => codeAt(secret, place, step - back)).some((good) =>
    /^[\w-]{16}$/.test(code) && same(good, code),
  );
}

const ticketAt = (secret: string, place: Place, userId: string, expires: number) =>
  `${expires}.${sign(secret, "ticket", place.kind, place.id, userId, expires)}`;

/** Proof that this person scanned this place's code a moment ago. */
export const issueTicket = (secret: string, place: Place, userId: string, now = Date.now()) =>
  ticketAt(secret, place, userId, now + TICKET_MS);

export function isValidTicket(secret: string, place: Place, userId: string, ticket: string, now = Date.now()) {
  const expires = Number(ticket.split(".")[0]);
  return Number.isSafeInteger(expires) && expires > now && same(ticketAt(secret, place, userId, expires), ticket);
}

/** What the phone signs with its fingerprint lock. It is different for every scan. */
export const ticketChallenge = (secret: string, ticket: string) => sign(secret, "challenge", ticket);
