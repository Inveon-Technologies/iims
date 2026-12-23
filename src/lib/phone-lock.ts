import "server-only";
import { createPublicKey, verify } from "node:crypto";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { memberPhones } from "@/db/schema";
import { env } from "./env";
import { ticketChallenge } from "./live-code";

type Phone = Pick<typeof memberPhones.$inferSelect, "credentialId" | "publicKey" | "counter">;

const site = () => ({ rpID: new URL(env().APP_URL).hostname, origin: new URL(env().APP_URL).origin });
const challengeFor = (ticket: string) => ticketChallenge(env().AUTH_SECRET, ticket);

/** Marks the keys that our phone app made. */
const APP_KEY = "app:";

/** Asks the browser to use the fingerprint lock: of the known phone, or to set it up on this one. */
export async function phoneLockOptions(ticket: string, person: { id: string; name: string }, phone?: Phone): Promise<PhoneLockOptions> {
  const { rpID } = site();
  const text = challengeFor(ticket);
  // A key made in our phone app stays in the app, and one made in a browser stays in the browser.
  if (phone?.credentialId.startsWith(APP_KEY)) return { challenge: text, appKey: phone.credentialId };
  const challenge = new Uint8Array(Buffer.from(text, "base64url"));
  if (phone) {
    const known = await generateAuthenticationOptions({
      rpID,
      challenge,
      allowCredentials: [{ id: phone.credentialId, transports: ["internal"] }],
      userVerification: "required",
    });
    return { challenge: text, known };
  }
  const setup = await generateRegistrationOptions({
    rpName: "Inveon LMS",
    rpID,
    challenge,
    userName: person.name,
    userID: new TextEncoder().encode(person.id),
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
  });
  return { challenge: text, setup };
}

/** What a page needs to use the fingerprint lock. `known` and `appKey` are for a phone that was set up before. */
export type PhoneLockOptions = {
  challenge: string;
  appKey?: string;
  known?: Awaited<ReturnType<typeof generateAuthenticationOptions>>;
  setup?: Awaited<ReturnType<typeof generateRegistrationOptions>>;
};

export type AppSignature = { id: string; publicKey?: string; signature: string };

/** Checks what our phone app signed after the fingerprint. The key is an Ed25519 key, 32 bytes long. */
function signedByApp(ticket: string, signature: string, publicKey: Uint8Array) {
  try {
    const key = createPublicKey({
      key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(publicKey).toString("base64url") }, format: "jwk",
    });
    return verify(null, Buffer.from(`inveon-lms:${challengeFor(ticket)}`), key, Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}

/** The new app to remember, or null when the answer does not hold. */
export function checkAppSetup(ticket: string, { id, publicKey, signature }: AppSignature): Phone | null {
  if (!publicKey || !id.startsWith(APP_KEY)) return null;
  const key = new Uint8Array(Buffer.from(publicKey, "base64url"));
  return signedByApp(ticket, signature, key) ? { credentialId: id, publicKey: key, counter: 0 } : null;
}

export const checkAppKnown = (ticket: string, { id, signature }: AppSignature, phone: Phone) =>
  id === phone.credentialId && id.startsWith(APP_KEY) && signedByApp(ticket, signature, phone.publicKey);

/** The new phone to remember, or null when the answer does not hold. */
export async function checkSetup(ticket: string, response: RegistrationResponseJSON): Promise<Phone | null> {
  const { rpID, origin } = site();
  try {
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response, expectedChallenge: challengeFor(ticket), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    });
    if (!verified) return null;
    const { id, publicKey, counter } = registrationInfo.credential;
    return { credentialId: id, publicKey: new Uint8Array(publicKey), counter };
  } catch {
    return null;
  }
}

/** The phone's new use counter, or null when the answer does not hold. */
export async function checkKnown(ticket: string, response: AuthenticationResponseJSON, phone: Phone): Promise<number | null> {
  const { rpID, origin } = site();
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response, expectedChallenge: challengeFor(ticket), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: phone.credentialId, publicKey: phone.publicKey, counter: phone.counter },
    });
    return verified ? authenticationInfo.newCounter : null;
  } catch {
    return null;
  }
}
