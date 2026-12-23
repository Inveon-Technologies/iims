/** A failure in words that the person who pays, or the institute's staff, can act on. */
export class PaymentProblem extends Error {
  constructor(message: string, readonly temporary = false) {
    super(message);
  }
}

export type Account = { apiUrl: string; keyId: string; secret: string };
/** What the rest of the app knows about a payment link, whoever the provider is. */
export type Link =
  | { state: "open" | "closed" }
  | { state: "paid"; amount: number; reference: string; method: string; paidAt: Date };

async function call({ apiUrl, keyId, secret }: Account, path: string, body?: object, headers?: Record<string, string>) {
  const response = await fetch(apiUrl + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString("base64")}`,
      "Content-Type": "application/json",
      ...headers,
    },
    signal: AbortSignal.timeout(15_000),
    body: body && JSON.stringify(body),
  }).catch(() => {
    throw new PaymentProblem("Razorpay could not be reached. Try again in a minute.", true);
  });
  const answer = await response.json().catch(() => null);
  if (response.ok && answer) return answer;
  if (response.status === 401) throw new PaymentProblem("Razorpay did not accept the keys.");
  // 409 means that the same request is still being worked on.
  if (response.ok || response.status >= 500 || response.status === 429 || response.status === 409) {
    throw new PaymentProblem("Razorpay is busy. Try again in a minute.", true);
  }
  throw new PaymentProblem(`Razorpay refused this: ${answer?.error?.description ?? response.status}`);
}

/** Reads one payment, which works only with a matching pair of keys. */
export const checkAccount = (account: Account) => call(account, "/payments?count=1");

type NewLink = { id: string; amount: number; description: string; expiresAt: Date; callbackUrl: string };

/** Sends no name, phone or email of the student. Whoever pays types their own on Razorpay's page. */
export async function createLink(account: Account, { id, amount, description, expiresAt, callbackUrl }: NewLink) {
  const link = await call(account, "/payment_links/", {
    amount,
    currency: "INR",
    accept_partial: false,
    reference_id: id,
    description,
    expire_by: Math.floor(expiresAt.getTime() / 1000),
    notify: { sms: false, email: false },
    reminder_enable: false,
    callback_url: callbackUrl,
    callback_method: "get",
  });
  return { linkId: String(link.id), url: String(link.short_url) };
}

const methods: Record<string, string> = { upi: "upi", card: "card", emi: "card", netbanking: "bank_transfer" };

export async function getLink(account: Account, linkId: string): Promise<Link> {
  const link = await call(account, `/payment_links/${encodeURIComponent(linkId)}`);
  if (link.status === "cancelled" || link.status === "expired") return { state: "closed" };
  const payment = link.payments?.find?.((item: { status: string }) => item.status === "captured");
  if (link.status !== "paid" || !payment) return { state: "open" };
  return {
    state: "paid",
    amount: Number(link.amount_paid),
    reference: String(payment.payment_id),
    method: methods[payment.method] ?? "online",
    paidAt: new Date(Number(payment.created_at) * 1000),
  };
}

/** Razorpay refuses this for a link that has just been paid. */
export const cancelLink = (account: Account, linkId: string) =>
  call(account, `/payment_links/${encodeURIComponent(linkId)}/cancel`, {});

export type Refund = { id: string; state: "sent" | "done" | "failed" };

const toRefund = (answer: { id: string; status: string }): Refund => ({
  id: String(answer.id),
  state: answer.status === "processed" ? "done" : answer.status === "failed" ? "failed" : "sent",
});

/** The key makes Razorpay give the same answer when a request is repeated, instead of paying twice. */
export const sendRefund = async (account: Account, paymentId: string, { key, amount, receipt }: { key: string; amount: number; receipt: string }) =>
  toRefund(
    await call(account, `/payments/${encodeURIComponent(paymentId)}/refund`, { amount, speed: "normal", receipt }, { "X-Refund-Idempotency": key }),
  );

export const getRefund = async (account: Account, refundId: string) =>
  toRefund(await call(account, `/refunds/${encodeURIComponent(refundId)}`));
