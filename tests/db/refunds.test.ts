/** Tries to misuse refunds, GST, logos and invoices: too much back, twice, by the wrong person, or a wrong tax sum. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createPeople } from "./people";

type Row = Record<string, unknown>;
let p: Awaited<ReturnType<typeof createPeople>>;
let course: string, today: string, admission: string;

const run = (who: string | null, query: string, values: unknown[] = []) =>
  p.as(who, async (db) => (await db.query<Row>(query, values)).rows, true);
const own = async (query: string, values: unknown[] = []) => (await p.owner.query<Row>(query, values)).rows;
const pay = async (amount: number, who = "adminA1") => {
  const id = randomUUID();
  await run(who, `insert into payments (id, institute_id, branch_id, admission_id, amount_paise, method, paid_on, number, receipt_no, student_name, course_name, balance_paise, received_by_name)
    values ($1, $2, $3, $4, $5, 'cash', $6, 0, '', '', '', 0, '')`, [id, p.instituteA, p.branchA1, admission, amount, today]);
  return id;
};
const refund = (payment: string, amount: number, { who = "adminA1", id = randomUUID() as string, less = false, online = false, on = today } = {}) =>
  run(who, "select make_refund($1, $2, $3, 'Left early', $4, $5, $6, 'cash', null)", [id, payment, amount, less, online, online ? null : on]).then(() => id);
const plan = async () => (await own("select * from fee_plans where admission_id = $1", [admission]))[0];
const balance = async () => Number((await own("select app_private.fee_balance($1) as left", [admission]))[0].left);
const one = async (id: string) => (await own("select * from refunds where id = $1", [id]))[0];
const messages = () => own("select kind, details from messages order by created_at");
const turnOnTax = async (gstin = "27ABCDE1234F1Z5") => {
  await run("ownerA", "insert into tax_settings (institute_id, is_on, legal_name) values ($1, true, 'Bright Private Limited')", [p.instituteA]);
  await run("ownerA", "update branches set gstin = $1 where id = $2", [gstin, p.branchA1]);
};
/** A payment that came in through the institute's own online account. */
const payOnline = async (amount: number, key = "rzp_live_abcdef123") => {
  await own("insert into payment_secrets (institute_id, sealed) values ($1, 'sealed') on conflict do nothing", [p.instituteA]);
  await own("insert into payment_settings (institute_id, key_id) values ($1, 'rzp_live_abcdef123') on conflict do nothing", [p.instituteA]);
  const [{ id }] = await own(
    `insert into online_payments (institute_id, purpose, branch_id, admission_id, amount_paise, key_id, status, link_id, url, expires_at, created_by)
     values ($1, 'fee', $2, $3, $4, $5, 'open', $6, 'https://rzp.io/x', now() + interval '1 day', 'ownerA') returning id`,
    [p.instituteA, p.branchA1, admission, amount, key, randomUUID()],
  );
  await run(null, "select settle_online_payment($1, $2, 'pay_1', 'upi', now())", [id, amount]);
  return id as string;
};
const claim = (id: string | null = null) => run(null, "select * from claim_refunds(5, $1)", [id]);

beforeAll(async () => {
  p = await createPeople();
  course = (await own("insert into courses (institute_id, name) values ($1, 'Python') returning id", [p.instituteA]))[0].id as string;
  today = (await own("select (now() at time zone 'Asia/Kolkata')::date::text as day"))[0].day as string;
}, 60_000);
afterAll(() => p?.close());
beforeEach(async () => {
  await own("truncate refunds, messages, message_settings, subscription_invoices, online_payments, payment_settings, payment_secrets, payments, fee_plans, admissions, tax_settings, audit_log cascade");
  await own("update branches set gstin = null");
  const [{ id: member }] = await own("select id from memberships where user_id = 'studentA1'");
  admission = (await own(
    `insert into admissions (institute_id, branch_id, course_id, name, phone, email, admitted_on, admission_no, number, membership_id)
     values ($1, $2, $3, 'Asha', '9876543210', 'asha@example.com', $4, '', 0, $5) returning id`, [p.instituteA, p.branchA1, course, today, member],
  ))[0].id as string;
  await own("insert into fee_plans (institute_id, branch_id, admission_id, total_paise, instalments) values ($1, $2, $3, 100000, $4)", [
    p.instituteA, p.branchA1, admission, JSON.stringify([{ due_on: today, amount: 60000 }, { due_on: "2099-01-01", amount: 40000 }]),
  ]);
});

test("only the people who look after the fees give money back, and only its student sees it", async () => {
  const payment = await pay(60000);
  for (const who of ["studentA1", "teacherA1", "adminA2", "ownerB", "outsider"]) {
    await expect(refund(payment, 100, { who }), who).rejects.toThrow(/privilege/);
  }
  const id = await refund(payment, 100);
  for (const who of ["ownerA", "adminA1", "studentA1"]) expect(await p.count(who, "select 1 from refunds"), who).toBe(1);
  for (const who of [null, "studentA2", "teacherA1", "adminA2", "ownerB"]) expect(await p.count(who, "select 1 from refunds"), String(who)).toBe(0);
  await expect(run("ownerA", "update refunds set amount_paise = 1")).rejects.toThrow(/permission denied/);
  await expect(run("studentA1", "select cancel_refund($1, 'Please')", [id])).rejects.toThrow(/privilege/);
});

test("no more goes back than came in, and a form sent twice counts once", async () => {
  const payment = await pay(60000);
  const id = randomUUID();
  await refund(payment, 25000, { id });
  await refund(payment, 25000, { id });
  expect(await own("select refund_no from refunds")).toEqual([{ refund_no: "A1-C0001" }]);
  await expect(refund(payment, 35001)).rejects.toThrow("more_than_paid");
  await expect(refund(payment, 0)).rejects.toThrow("more_than_paid");
  await expect(refund(payment, 100, { on: "2099-01-01" })).rejects.toThrow("refund_day");
  await refund(payment, 35000);
  expect(await balance()).toBe(100000);
  // A receipt whose money went back cannot disappear.
  await expect(run("adminA1", "update payments set cancel_reason = 'Typed wrong' where id = $1", [payment])).rejects.toThrow("has_refund");
});

test("two refunds at the same moment cannot give back more than was paid", async () => {
  const payment = await pay(60000);
  const results = await Promise.allSettled([refund(payment, 40000), refund(payment, 40000)]);
  expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
});

test("the fees either stay, so the student owes it again, or become less from the last instalment", async () => {
  const payment = await pay(60000);
  await refund(payment, 10000);
  expect(await balance()).toBe(50000);
  expect(await own("select paid_paise from fee_instalments order by position")).toEqual([{ paid_paise: "50000" }, { paid_paise: "0" }]);

  const id = await refund(payment, 45000, { less: true });
  expect(await plan()).toMatchObject({ discount_paise: "45000", instalments: [{ due_on: today, amount: 55000 }], discount_reason: "refund A1-C0002" });
  expect(await balance()).toBe(50000);

  await run("adminA1", "select cancel_refund($1, 'Money was not given')", [id]);
  expect(await plan()).toMatchObject({ discount_paise: "0", discount_reason: null, instalments: [{ due_on: today, amount: 100000 }] });
  expect(await balance()).toBe(50000);
  await expect(run("adminA1", "select cancel_refund($1, 'Again')", [id])).rejects.toThrow("refund_changed");
});

test("a cancelled refund cannot make a student pay more than the fees", async () => {
  const payment = await pay(100000);
  const id = await refund(payment, 20000);
  await pay(20000);
  await expect(run("adminA1", "select cancel_refund($1, 'Mistake')", [id])).rejects.toThrow("fees_changed");
});

test("an online refund is sent once, asked about later, and cannot be cancelled when it is done", async () => {
  const payment = await payOnline(60000);
  const byHand = await pay(100);
  await expect(refund(byHand, 100, { online: true })).rejects.toThrow("not_online");
  const id = await refund(payment, 60000, { online: true, less: true });
  await expect(run("adminA1", "select cancel_refund($1, 'Too late')", [id])).rejects.toThrow("refund_changed");
  expect(await claim()).toMatchObject([{ id, attempt: 0, provider_id: null, payment_reference: "pay_1", amount: "60000", sealed: "sealed" }]);
  expect(await claim()).toEqual([]);
  expect((await messages()).map(({ kind }) => kind)).toEqual(["receipt"]);
  await run(null, "select finish_refund($1, 'rfnd_1', 'sent', null)", [id]);
  expect(await claim(id)).toMatchObject([{ provider_id: "rfnd_1" }]);
  await run(null, "select finish_refund($1, 'rfnd_1', 'done', null)", [id]);
  await run(null, "select finish_refund($1, 'rfnd_1', 'failed', 'late answer')", [id]);
  expect(await one(id)).toMatchObject({ status: "done", problem: null });
  expect((await messages()).map(({ kind }) => kind)).toEqual(["receipt", "refund"]);
});

test("a refused refund is tried again with a new number, or finished by hand", async () => {
  const id = await refund(await payOnline(60000), 500, { online: true });
  await expect(run("adminA1", "select sort_refund($1, null, null)", [id])).rejects.toThrow("refund_changed");
  await run(null, "select finish_refund($1, null, 'failed', 'Not enough money in the account')", [id]);
  await run("adminA1", "select sort_refund($1, null, null)", [id]);
  expect(await claim()).toMatchObject([{ id, attempt: 1 }]);
  await run(null, "select finish_refund($1, null, 'failed', 'Again')", [id]);
  await expect(run("studentA1", "select sort_refund($1, 'cash', null)", [id])).rejects.toThrow(/privilege/);
  await run("adminA1", "select sort_refund($1, 'cash', null)", [id]);
  expect(await one(id)).toMatchObject({ status: "done", method: "cash", problem: null });
});

test("money without a receipt goes back once and does not count as fees", async () => {
  await pay(100000);
  const payment = await payOnline(5000);
  expect(await own("select problem from online_payments")).toEqual([{ problem: "more_than_due" }]);
  await expect(run("teacherA1", "select refund_extra_payment($1)", [payment])).rejects.toThrow(/privilege/);
  await run("adminA1", "select refund_extra_payment($1)", [payment]);
  await expect(run("adminA1", "select refund_extra_payment($1)", [payment])).rejects.toThrow("not_online");
  expect(await balance()).toBe(0);
  expect(await claim()).toMatchObject([{ amount: "5000" }]);
});

test("a receipt keeps the tax of its day, to the paisa, and a refund has its share", async () => {
  const before = await pay(100);
  await turnOnTax();
  const payment = await pay(11801);
  await run("adminA1", "update fee_plans set tax_state = '29' where admission_id = $1", [admission]);
  await pay(11800);
  await run("ownerA", "update tax_settings set is_on = false");
  await pay(500);
  const rows = await own("select gstin, legal_name, place_of_supply, gst_rate, taxable_paise, cgst_paise, sgst_paise, igst_paise from payments order by number");
  expect(rows[0]).toMatchObject({ gstin: null, taxable_paise: null });
  expect(rows[1]).toEqual({
    gstin: "27ABCDE1234F1Z5", legal_name: "Bright Private Limited", place_of_supply: "27", gst_rate: "18.00",
    taxable_paise: "10001", cgst_paise: "900", sgst_paise: "900", igst_paise: "0",
  });
  expect(rows[2]).toMatchObject({ place_of_supply: "29", taxable_paise: "10000", cgst_paise: "0", igst_paise: "1800" });
  expect(rows[3]).toMatchObject({ gstin: null });
  expect(await one(await refund(payment, 1180))).toMatchObject({ taxable_paise: "1000", cgst_paise: "90", sgst_paise: "90", igst_paise: "0" });
  expect(await one(await refund(before, 100))).toMatchObject({ taxable_paise: null });
});

test("only the owner changes GST and the logo", async () => {
  await expect(run("adminA1", "insert into tax_settings (institute_id, legal_name) values ($1, 'X Y')", [p.instituteA])).rejects.toThrow(/row-level/);
  await expect(run("adminA1", "update branches set gstin = '27ABCDE1234F1Z5' where id = $1", [p.branchA1])).rejects.toThrow("owner_only");
  await expect(turnOnTax("27ABC")).rejects.toThrow(/gstin/);
  for (const who of ["adminA1", "ownerB", null]) await expect(run(who, "select set_logo($1, 'image/png', 'x')", [p.instituteA]), String(who)).rejects.toThrow(/privilege/);
  await run("ownerA", "select set_logo($1, 'image/png', 'x')", [p.instituteA]);
  expect(await run(null, "select type from get_logo($1)", [p.instituteA])).toEqual([{ type: "image/png" }]);
  await expect(run("ownerA", "select 1 from institute_logos")).rejects.toThrow(/permission denied/);
  await run("ownerA", "select set_logo($1, null, null)", [p.instituteA]);
  expect(await run(null, "select type from get_logo($1)", [p.instituteA])).toEqual([]);
});

test("receipts by hand are emailed only when the owner turns it on", async () => {
  await pay(100);
  expect(await messages()).toEqual([]);
  await run("ownerA", "insert into message_settings (institute_id, receipts) values ($1, true)", [p.instituteA]);
  await pay(200);
  expect(await messages()).toMatchObject([{ kind: "receipt", details: { number: "A1-R0002", amount: 200, balance: 99700, has_login: true } }]);
});

test("a paid subscription gets one invoice, once Inveon has given its details", async () => {
  const [{ id: plan }] = await own("insert into plans (name, student_limit, monthly_paise) values ('Small', 100, 118000) returning id");
  const subscribe = async () => {
    const [{ id }] = await own(
      `insert into online_payments (institute_id, purpose, plan_id, months, student_limit, amount_paise, status, link_id, url, expires_at, created_by)
       values ($1, 'subscription', $2, 1, 100, 118000, 'open', $3, 'https://rzp.io/x', now() + interval '1 day', 'ownerA') returning id`,
      [p.instituteA, plan, randomUUID()],
    );
    await run(null, "select settle_online_payment($1, 118000, 'pay_9', 'upi', now())", [id]);
  };
  await subscribe();
  expect(await own("select 1 from subscription_invoices")).toEqual([]);
  await run("ownerA", "update inveon_details set legal_name = 'Fake'");
  expect(await own("select legal_name from inveon_details")).toEqual([{ legal_name: null }]);
  await own("update inveon_details set legal_name = 'Inveon', gstin = '27ABCDE1234F1Z5'");
  await subscribe();
  expect(await run("ownerA", "select invoice_no, description, taxable_paise, cgst_paise, igst_paise, seller ->> 'name' as seller from subscription_invoices")).toEqual([
    { invoice_no: "INV-0001", description: "IIMS, Small, 1 month", taxable_paise: "100000", cgst_paise: "9000", igst_paise: "0", seller: "Inveon" },
  ]);
  for (const who of ["adminA1", "ownerB"]) expect(await p.count(who, "select 1 from subscription_invoices"), who).toBe(0);
});
