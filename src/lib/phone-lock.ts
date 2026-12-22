import "server-only";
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

/** Asks the browser to use the fingerprint lock: of the known phone, or to set it up on this one. */
export async function phoneLockOptions(ticket: string, person: { id: string; name: string }, phone?: Phone) {
  const { rpID } = site();
  const challenge = new Uint8Array(Buffer.from(challengeFor(ticket), "base64url"));
  if (phone) {
    const known = await generateAuthenticationOptions({
      rpID,
      challenge,
      allowCredentials: [{ id: phone.credentialId, transports: ["internal"] }],
      userVerification: "required",
    });
    return { known };
  }
  const setup = await generateRegistrationOptions({
    rpName: "Inveon LMS",
    rpID,
    challenge,
    userName: person.name,
    userID: new TextEncoder().encode(person.id),
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
  });
  return { setup };
}

export type PhoneLockOptions = Awaited<ReturnType<typeof phoneLockOptions>>;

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
