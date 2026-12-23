import { afterEach, expect, test, vi } from "vitest";
import { checkAccount, createLink, getLink, PaymentProblem } from "@/lib/razorpay";

afterEach(() => vi.unstubAllGlobals());

const account = { apiUrl: "https://pay.test/v1", keyId: "rzp_live_abc", secret: "s3cret" };
const answer = (status: number, body: unknown) => {
  const fetch = vi.fn<(url: string, request: RequestInit) => Promise<Response>>(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

test("a new link asks for the exact amount and says nothing about the student", async () => {
  const fetch = answer(200, { id: "plink_1", short_url: "https://rzp.io/i/1", status: "created" });
  const link = await createLink(account, {
    id: "0b0e8f1c-4f4e-4c53-9d0f-0d6f7c1f2a11", amount: 550050, description: "Fees for PUNE-0001",
    expiresAt: new Date("2027-01-04T00:00:00Z"), callbackUrl: "https://iims.test/pay/1",
  });
  expect(link).toEqual({ linkId: "plink_1", url: "https://rzp.io/i/1" });
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe("https://pay.test/v1/payment_links/");
  expect((request.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa("rzp_live_abc:s3cret")}`);
  const body = JSON.parse(String(request.body));
  expect(body).toMatchObject({ amount: 550050, currency: "INR", accept_partial: false, expire_by: 1799020800, callback_method: "get" });
  expect(body.reference_id.length).toBeLessThanOrEqual(40);
  expect(body.customer).toBeUndefined();
});

test("a link counts as paid only with a captured payment", async () => {
  const payment = { payment_id: "pay_1", method: "netbanking", status: "captured", created_at: 1799020800, amount: 5000 };
  const read = (body: object) => {
    answer(200, body);
    return getLink(account, "plink_1");
  };
  expect(await read({ status: "created", payments: null })).toEqual({ state: "open" });
  expect(await read({ status: "paid", amount_paid: 5000, payments: [{ ...payment, status: "failed" }] })).toEqual({ state: "open" });
  expect(await read({ status: "paid", amount_paid: 5000, payments: [payment] })).toEqual({
    state: "paid", amount: 5000, reference: "pay_1", method: "bank_transfer", paidAt: new Date("2027-01-04T00:00:00Z"),
  });
  expect(await read({ status: "paid", amount_paid: 5000, payments: [{ ...payment, method: "wallet" }] })).toMatchObject({ method: "online" });
  expect(await read({ status: "expired" })).toEqual({ state: "closed" });
});

test("problems are explained, and only passing ones are tried again", async () => {
  const problem = async (status: number, body: unknown) => {
    answer(status, body);
    const error = await checkAccount(account).catch((caught: PaymentProblem) => caught);
    return [error.message, error.temporary];
  };
  expect(await problem(401, { error: {} })).toEqual(["Razorpay did not accept the keys.", false]);
  expect(await problem(400, { error: { description: "Amount is too high" } })).toEqual(["Razorpay refused this: Amount is too high", false]);
  expect((await problem(503, "down"))[1]).toBe(true);
  expect((await problem(429, {}))[1]).toBe(true);
  vi.stubGlobal("fetch", async () => { throw new TypeError("network"); });
  await expect(checkAccount(account)).rejects.toMatchObject({ temporary: true });
});
