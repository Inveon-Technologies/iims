import { createHmac } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { connectPage, fetchLead, isSigned, isTestLead, readEvents, readLead } from "@/lib/meta";

afterEach(() => vi.unstubAllGlobals());

const account = { apiUrl: "https://meta.test", token: "t" };

test("a call counts only with a signature made with the institute's secret", () => {
  const body = Buffer.from('{"object":"page"}');
  const signature = `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;
  expect(isSigned(body, signature, "secret")).toBe(true);
  expect(isSigned(body, signature, "other")).toBe(false);
  expect(isSigned(Buffer.from('{"object":"user"}'), signature, "secret")).toBe(false);
  expect(isSigned(body, null, "secret")).toBe(false);
});

test("lead forms are read, and other news from the page is left out", () => {
  const entry = [{
    id: "10",
    changes: [
      { field: "leadgen", value: { leadgen_id: "77", page_id: "10" } },
      { field: "feed", value: { post_id: "5" } },
    ],
  }];
  expect(readEvents({ object: "page", entry })).toEqual([{ channel: "page", account: "10", id: "77" }]);
  expect(readEvents({ object: "user", entry })).toEqual([]);
  expect(readEvents({})).toEqual([]);
});

test("WhatsApp messages carry the name and number, or say that the number is hidden", () => {
  const read = (message: object, contact: object) =>
    readEvents({
      object: "whatsapp_business_account",
      entry: [{ id: "1", changes: [{ field: "messages", value: { metadata: { phone_number_id: "55" }, contacts: [contact], messages: [message] } }] }],
    });
  expect(
    read(
      { id: "a", from: "919812345678", type: "text", text: { body: "Fees?" }, referral: { headline: "Python in 90 days" } },
      { wa_id: "919812345678", profile: { name: "Isha" } },
    ),
  ).toEqual([{
    channel: "whatsapp", account: "55", id: "a", name: "Isha", phone: "+919812345678", text: "Fees?",
    message: "Fees?\n\nFrom the ad: Python in 90 days",
  }]);
  expect(read({ id: "b", from_user_id: "IN.1", type: "image" }, { user_id: "IN.1", profile: { username: "isha" } })).toEqual([
    { channel: "whatsapp", account: "55", id: "b", name: "isha", phone: null, text: "", message: "Sent a photo." },
  ]);
  expect(read({ id: "c", from: "919812345678", type: "reaction" }, {})).toEqual([]);
});

test("the answers of a form become an enquiry, with other questions in the message", () => {
  expect(
    readLead({
      platform: "ig",
      field_data: [
        { name: "first_name", values: ["Isha"] }, { name: "last_name", values: ["Rao"] }, { name: "whatsapp_number", values: ["+919812345678"] },
        { name: "email", values: ["isha@example.com"] }, { name: "which_time_suits_you?", values: ["Evening", "Weekend"] }, { name: "city", values: [""] },
      ],
    }),
  ).toEqual({
    name: "Isha Rao", phone: "+919812345678", email: "isha@example.com", message: "Which time suits you?: Evening, Weekend", source: "instagram",
  });
  expect(isTestLead(readLead({ field_data: [{ name: "full_name", values: ["<test lead: dummy data for full_name>"] }] }))).toBe(true);
});

test("a lead is still read when Meta does not know the field for Instagram", async () => {
  const fetch = vi.fn(async (url: string) =>
    url.includes("platform")
      ? Response.json({ error: { code: 100 } }, { status: 400 })
      : Response.json({ field_data: [{ name: "full_name", values: ["Isha"] }] }),
  );
  vi.stubGlobal("fetch", fetch);
  expect(await fetchLead(account, "77")).toMatchObject({ name: "Isha", source: "facebook" });
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("Meta's errors become advice, and only passing ones are tried again", async () => {
  const fail = (status: number, code: number) => {
    vi.stubGlobal("fetch", async () => Response.json({ error: { code } }, { status }));
    return connectPage(account, "10").catch((error) => [error.message, error.temporary]);
  };
  expect(await fail(400, 190)).toEqual([expect.stringContaining("access token"), false]);
  expect(await fail(403, 200)).toEqual([expect.stringContaining("permissions"), false]);
  expect(await fail(400, 4)).toEqual([expect.any(String), true]);
  expect(await fail(500, 99)).toEqual([expect.any(String), true]);
});
