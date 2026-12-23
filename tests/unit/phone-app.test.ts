import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pushFor } from "@/lib/message-text";
import { checkAppKnown, checkAppSetup, phoneLockOptions } from "@/lib/phone-lock";
import { sendPush } from "@/lib/push";
import { SendProblem } from "@/lib/whatsapp";

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://lms.example.com");
  vi.stubEnv("AUTH_SECRET", "s".repeat(32));
  vi.stubEnv("DATABASE_APP_URL", "postgres://x");
  vi.stubEnv("DATABASE_AUTH_URL", "postgres://x");
});
afterEach(() => vi.unstubAllGlobals());

const ID = "app:123e4567-e89b-42d3-a456-426614174000";
const asha = { id: "1", name: "Asha" };

test("the app's fingerprint key holds only for its own scan and its own phone", async () => {
  const phone = () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    return {
      publicKey: publicKey.export({ format: "jwk" }).x!,
      sign: (challenge: string) => sign(null, Buffer.from(`inveon-lms:${challenge}`), privateKey).toString("base64url"),
    };
  };
  const mine = phone();
  const { challenge, setup } = await phoneLockOptions("ticket", asha);
  expect(setup).toBeDefined();
  const saved = checkAppSetup("ticket", { id: ID, publicKey: mine.publicKey, signature: mine.sign(challenge) });
  expect(saved).toMatchObject({ credentialId: ID, counter: 0 });
  expect(checkAppSetup("other ticket", { id: ID, publicKey: mine.publicKey, signature: mine.sign(challenge) })).toBeNull();
  expect(checkAppSetup("ticket", { id: "browser-key", publicKey: mine.publicKey, signature: mine.sign(challenge) })).toBeNull();
  expect(checkAppSetup("ticket", { id: ID, signature: mine.sign(challenge) })).toBeNull();

  const next = await phoneLockOptions("next", asha, saved!);
  expect(next).toEqual({ challenge: next.challenge, appKey: ID });
  expect(checkAppKnown("next", { id: ID, signature: mine.sign(next.challenge) }, saved!)).toBe(true);
  expect(checkAppKnown("next", { id: ID, signature: mine.sign(challenge) }, saved!)).toBe(false);
  expect(checkAppKnown("next", { id: ID, signature: phone().sign(next.challenge) }, saved!)).toBe(false);
  expect(checkAppKnown("next", { id: `${ID}0`, signature: mine.sign(next.challenge) }, saved!)).toBe(false);
});

test("a notification names no amount and no person", () => {
  const push = pushFor({
    kind: "fee_due", name: "Asha Patil", institute: "Bright", slug: "bright", details: { amount: 500000, due_on: "2027-01-04", overdue: false },
  });
  expect(push).toMatchObject({ title: "Bright", path: "/i/bright/fees" });
  expect(push.body).not.toMatch(/Asha|5,000/);
});

test("phones without the app are reported, and other problems are explained", async () => {
  const text = { title: "Bright", body: "A fee is due.", path: "/i/bright/fees" };
  const answer = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
  answer(200, { data: [{ status: "ok", id: "1" }, { status: "error", details: { error: "DeviceNotRegistered" } }] });
  expect(await sendPush(["a", "b"], text)).toEqual({ gone: ["b"], providerId: "1" });
  answer(200, { data: [{ status: "error", details: { error: "InvalidCredentials" } }] });
  await expect(sendPush(["a"], text)).rejects.toThrow(SendProblem);
  answer(503, {});
  await expect(sendPush(["a"], text)).rejects.toMatchObject({ temporary: true });
  await expect(sendPush([], text)).rejects.toThrow("no longer has the app");
});
