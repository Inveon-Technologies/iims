import { afterEach, expect, test, vi } from "vitest";
import { emailFor, templates, whatsappFor } from "@/lib/message-text";
import { seal, unseal } from "@/lib/seal";
import { SendProblem, sendWhatsapp, whatsappNumber } from "@/lib/whatsapp";

afterEach(() => vi.unstubAllGlobals());

test("phone numbers are completed for WhatsApp, or refused", () => {
  expect(whatsappNumber("98765 43210")).toBe("919876543210");
  expect(whatsappNumber("09876543210")).toBe("919876543210");
  expect(whatsappNumber("+91 98765-43210")).toBe("919876543210");
  expect(whatsappNumber("+971 50 123 4567")).toBe("971501234567");
  expect(whatsappNumber("2345678")).toBeNull();
});

test("a sealed token opens only with the same secret, and only unchanged", () => {
  const sealed = seal("a".repeat(32), "EAAtoken");
  expect(sealed).not.toContain("EAAtoken");
  expect(unseal("a".repeat(32), sealed)).toBe("EAAtoken");
  expect(unseal("b".repeat(32), sealed)).toBeNull();
  const changed = Buffer.from(sealed, "base64");
  changed[changed.length - 1] ^= 1;
  expect(unseal("a".repeat(32), changed.toString("base64"))).toBeNull();
  expect(unseal("a".repeat(32), "")).toBeNull();
});

const message = { name: "Asha", institute: "Bright", slug: "bright" };
const fee = { ...message, kind: "fee_due" as const, details: { amount: 500000, due_on: "2027-01-04", overdue: true, has_login: false } };
const offer = {
  ...message, kind: "offer" as const,
  details: { offer: "10% off", text: "Join before Monday.\n\nBring a friend.", ends_on: "2027-01-04", stop: "abc" },
};
const missed = { ...message, kind: "missed_class" as const, details: { batch: "Morning", held_on: "2027-01-04", has_login: true } };

test("the words sent to WhatsApp fill exactly the gaps of the registered text", () => {
  for (const item of [fee, missed, offer]) {
    const { template, words } = whatsappFor(item, "https://iims.test");
    const { text } = Object.values(templates).find(({ name }) => name === template)!;
    expect(Object.keys(words).sort()).toEqual([...text.matchAll(/{{(\w+)}}/g)].map((gap) => gap[1]).sort());
  }
});

test("emails link to the site only for people who can sign in", () => {
  const overdue = emailFor(fee, "https://iims.test");
  expect(overdue.subject).toBe("Fees overdue since 4 Jan 2027");
  expect(overdue.lines[0]).toBe("The fee of ₹5,000 for Asha at Bright was due on 4 Jan 2027.");
  expect(overdue.action).toBeUndefined();
  expect(emailFor(missed, "https://iims.test").action?.url).toBe("https://iims.test/i/bright/attendance");
});

test("an offer says until when, and how to get no more of them", () => {
  const mail = emailFor(offer, "https://iims.test");
  expect(mail.subject).toBe("10% off at Bright");
  expect(mail.lines).toContain("Bring a friend.");
  expect(mail.lines.at(-1)).toContain("4 Jan 2027");
  expect(mail.stopUrl).toBe("https://iims.test/stop/abc");
  expect(whatsappFor(offer, "https://iims.test").words.link).toBe("https://iims.test/stop/abc");
});

test("WhatsApp errors become advice, and only passing ones are tried again", async () => {
  const send = (status: number, body: unknown) => {
    vi.stubGlobal("fetch", async () => Response.json(body, { status }));
    return sendWhatsapp({
      apiUrl: "https://wa.test", token: "t", phoneId: "1", to: "919876543210", template: "x", language: "en", words: { a: "b\n c" },
    }).catch((error: SendProblem) => [error.message, error.temporary]);
  };
  expect(await send(200, { messages: [{ id: "wamid.1" }] })).toBe("wamid.1");
  expect(await send(401, { error: { code: 190 } })).toEqual([expect.stringContaining("access token"), false]);
  expect(await send(400, { error: { code: 131026 } })).toEqual(["This number cannot receive WhatsApp messages.", false]);
  expect(await send(429, { error: { code: 130429 } })).toEqual(["WhatsApp is busy.", true]);
  expect(await send(503, "down")).toEqual(["WhatsApp refused the message (503).", true]);
  expect(await send(400, { error: { code: 99999 } })).toEqual(["WhatsApp refused the message (99999).", false]);
});
