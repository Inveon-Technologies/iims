import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asUser, asVisitor } from "@/db";
import { env } from "./env";
import { logError } from "./log-error";
import { cancelLink, createLink, getLink, getRefund, PaymentProblem, sendRefund, type Account, type Link } from "./razorpay";
import { unseal } from "./seal";

const AT_ONCE = 5;
const DAY = 86_400_000;

type Keys = { key_id: string | null; sealed: string | null };
type Open = Keys & {
  id: string; purpose: "fee" | "subscription" | "course"; link_id: string; expires_at: string; unwanted: boolean; old_key: string | null;
};
type Started = Partial<Keys> & {
  id: string; status: "new" | "open"; amount: string; url: string | null; description: string; expires_at: string; same: boolean;
};

/** Inveon's own account, for subscriptions. Null when its keys are not set. */
export function inveonAccount(): Account | null {
  const { RAZORPAY_API_URL, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = env();
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) return null;
  return { apiUrl: RAZORPAY_API_URL, keyId: RAZORPAY_KEY_ID, secret: RAZORPAY_KEY_SECRET };
}

function instituteAccount({ key_id, sealed }: Partial<Keys>): Account | null {
  const secret = sealed && unseal(env().AUTH_SECRET, sealed);
  return key_id && secret ? { apiUrl: env().RAZORPAY_API_URL, keyId: key_id, secret } : null;
}

const settle = (id: string, link: Extract<Link, { state: "paid" }>) =>
  asVisitor((tx) =>
    tx.execute(sql`select settle_online_payment(${id}, ${link.amount}, ${link.reference}, ${link.method}, ${link.paidAt.toISOString()})`),
  );
const close = (id: string, problem: string | null = null) =>
  asVisitor((tx) => tx.execute(sql`select close_online_payment(${id}, ${problem})`));

/** Asks the provider about one link and writes down what it says. */
async function check(payment: Open) {
  const account = payment.purpose === "subscription" ? inveonAccount() : instituteAccount(payment);
  try {
    if (!account) throw new PaymentProblem("The keys are missing.");
    let link = await getLink(account, payment.link_id);
    if (link.state === "open" && payment.unwanted) {
      try {
        await cancelLink(account, payment.link_id);
        link = { state: "closed" };
      } catch {
        // It may have been paid a moment ago.
        link = await getLink(account, payment.link_id);
      }
    }
    if (link.state === "paid") await settle(payment.id, link);
    if (link.state === "closed") await close(payment.id);
  } catch (error) {
    if (!(error instanceof PaymentProblem)) return logError("A payment could not be checked", error);
    if (error.temporary) return;
    // With other keys, or long after the link has ended, there is no point in asking again. Staff look it up instead.
    const over = Date.now() > new Date(payment.expires_at).getTime() + DAY;
    if (payment.old_key || over) await close(payment.id, payment.old_key?.startsWith("rzp_test_") ? null : "not_checked");
  }
}

const claim = (id: string | null) =>
  asVisitor(async (tx) => (await tx.execute<Open>(sql`select * from claim_online_payments(${AT_ONCE}, ${id})`)).rows);

/** Looks at the links whose turn it is. The app's timer calls this. */
export async function checkOpenPayments() {
  for (;;) {
    const open = await claim(null);
    await Promise.all(open.map(check));
    if (open.length < AT_ONCE) return;
  }
}

/** Looks at one link now, when someone returns from paying. */
export async function checkPayment(id: string) {
  for (const payment of await claim(id)) await check(payment);
}

type WaitingRefund = Keys & { id: string; attempt: number; provider_id: string | null; payment_reference: string; amount: string; refund_no: string };

/** Sends one refund, or asks how far it is. */
async function moveRefund(refund: WaitingRefund) {
  const finish = (state: string, id: string | null, problem: string | null = null) =>
    asVisitor((tx) => tx.execute(sql`select finish_refund(${refund.id}, ${id}, ${state}, ${problem})`));
  const account = instituteAccount(refund);
  try {
    if (!account) throw new PaymentProblem("The account that took this payment is no longer connected.");
    // A new try after a refusal needs a new key and a new receipt number.
    const receipt = refund.attempt ? `${refund.refund_no}-${refund.attempt}` : refund.refund_no;
    const answer = refund.provider_id
      ? await getRefund(account, refund.provider_id)
      : await sendRefund(account, refund.payment_reference, { key: `${refund.id}-${refund.attempt}`, amount: Number(refund.amount), receipt });
    await finish(answer.state, answer.id, answer.state === "failed" ? "The bank did not accept the refund." : null);
  } catch (error) {
    if (!(error instanceof PaymentProblem)) return logError("A refund could not be sent", error);
    // While a refund is on its way, a refused question says nothing about the money.
    if (!error.temporary && !refund.provider_id) await finish("failed", null, error.message);
  }
}

const claimRefunds = (id: string | null) =>
  asVisitor(async (tx) => (await tx.execute<WaitingRefund>(sql`select * from claim_refunds(${AT_ONCE}, ${id})`)).rows);

export async function sendRefunds() {
  for (;;) {
    const waiting = await claimRefunds(null);
    await Promise.all(waiting.map(moveRefund));
    if (waiting.length < AT_ONCE) return;
  }
}

/** Sends one refund right after someone asked for it. */
export async function sendRefundNow(id: string) {
  for (const refund of await claimRefunds(id)) await moveRefund(refund);
}

/** Returns the address where the person can pay. `start` writes the payment down, or finds the open one. */
async function payAt(userId: string, start: SQL, toAccount: (row: Started) => Account | null): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await asUser(userId, async (tx) => (await tx.execute<Started>(start)).rows[0]);
    if (row.status === "open" && row.same && row.url) return row.url;
    const account = toAccount(row);
    if (!account) {
      if (row.status === "new") await close(row.id);
      throw new PaymentProblem("Online payment is not set up correctly. Please tell the office.");
    }
    if (row.status === "open") {
      // The amount or the plan has changed, so the earlier link has to go before a new one is made.
      const [earlier] = await claim(row.id);
      if (earlier) await check({ ...earlier, unwanted: true });
      continue;
    }
    try {
      const link = await createLink(account, {
        id: row.id, amount: Number(row.amount), description: row.description, expiresAt: new Date(row.expires_at),
        callbackUrl: `${env().APP_URL}/pay/${row.id}`,
      });
      await asVisitor((tx) => tx.execute(sql`select open_online_payment(${row.id}, ${link.linkId}, ${link.url})`));
      return link.url;
    } catch (error) {
      await close(row.id);
      throw error;
    }
  }
  throw new PaymentProblem("An earlier payment is still being checked. Try again in a minute.");
}

export const feePaymentUrl = (userId: string, admissionId: string, everything: boolean) =>
  payAt(userId, sql`select * from start_fee_payment(${admissionId}, ${everything})`, instituteAccount);

export const subscriptionPaymentUrl = (userId: string, instituteId: string, planId: string, months: number) =>
  payAt(userId, sql`select * from start_subscription_payment(${instituteId}, ${planId}, ${months})`, inveonAccount);

export const coursePaymentUrl = (userId: string, code: string, name: string, phone: string) =>
  payAt(userId, sql`select * from start_course_payment(${code}, ${name}, ${phone})`, instituteAccount);
