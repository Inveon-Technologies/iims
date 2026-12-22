import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createPeople } from "./people";

type People = Awaited<ReturnType<typeof createPeople>>;
let p: People;
let course: string;
let today: string;

beforeAll(async () => {
  p = await createPeople();
  course = (await p.owner.query("insert into courses (institute_id, name) values ($1, 'Python') returning id", [p.instituteA])).rows[0].id;
  today = (await p.owner.query("select (now() at time zone 'Asia/Kolkata')::date::text as day")).rows[0].day;
}, 30_000);
afterAll(() => p.close());
beforeEach(async () => {
  await p.owner.query("truncate audit_log, messages, online_payments, payment_settings, payment_secrets, payments, fee_plans, admissions, inveon_staff cascade");
  await p.owner.query("update subscriptions set plan_id = null, student_limit = 100, monthly_paise = 0, until = $1::date + 30, note = null", [today]);
  await p.owner.query("delete from plans");
});

const daysFrom = (count: number) =>
  new Date(Date.parse(today) + count * 86_400_000).toISOString().slice(0, 10);
const keep = <T extends object>(who: string | null, query: string, values: unknown[] = []) =>
  p.as(who, async (db) => (await db.query<T>(query, values)).rows, true);

const admit = async (fields: Record<string, unknown> = {}, who?: string) => {
  const all: Record<string, unknown> = {
    institute_id: p.instituteA, branch_id: p.branchA1, course_id: course, name: "Asha", phone: "9876543210", admitted_on: today, ...fields,
  };
  const names = Object.keys(all);
  const text = `insert into admissions (${names}, admission_no, number) values (${names.map((_, i) => `$${i + 1}`)}, '', 0) returning id`;
  return ((who ? await keep(who, text, Object.values(all)) : (await p.owner.query(text, Object.values(all))).rows)[0] as { id: string }).id;
};
const studentLogin = async () =>
  (await p.owner.query("select id from memberships where user_id = 'studentA1'")).rows[0].id as string;
const owe = (admission: string, parts: [due: string, amount: number][]) =>
  p.owner.query("insert into fee_plans (institute_id, branch_id, admission_id, total_paise, instalments) values ($1, $2, $3, $4, $5)", [
    p.instituteA, p.branchA1, admission, parts.reduce((sum, [, amount]) => sum + amount, 0),
    JSON.stringify(parts.map(([due_on, amount]) => ({ due_on, amount }))),
  ]);
const connect = async (key = "rzp_live_abcdef123") => {
  await keep("ownerA", "insert into payment_secrets (institute_id, sealed) values ($1, 'sealed')", [p.instituteA]);
  await keep("ownerA", "insert into payment_settings (institute_id, key_id) values ($1, $2)", [p.instituteA, key]);
};
type Started = { id: string; status: string; amount: string; same: boolean; url: string | null; sealed?: string };
const start = async (admission: string, everything = false, who = "studentA1") =>
  (await keep<Started>(who, "select * from start_fee_payment($1, $2)", [admission, everything]))[0];
const opened = async (row: { id: string }) => {
  await keep(null, "select open_online_payment($1, $2, 'https://rzp.io/x')", [row.id, `plink_${row.id}`]);
  return row.id;
};
const settle = (id: string, amount: number, reference = "pay_1") =>
  keep(null, "select settle_online_payment($1, $2, $3, 'upi', now())", [id, amount, reference]);
const online = async (id: string) => (await p.owner.query("select * from online_payments where id = $1", [id])).rows[0];
const receipts = async () => (await p.owner.query("select * from payments order by number")).rows;

async function owingStudent(parts: [string, number][] = [[daysFrom(-10), 200000], [today, 100000], [daysFrom(30), 300000]]) {
  const admission = await admit({ membership_id: await studentLogin() });
  await owe(admission, parts);
  return admission;
}

test("a student pays what is due, and the receipt is written once", async () => {
  await connect();
  const admission = await owingStudent();
  const row = await start(admission);
  expect(row).toMatchObject({ status: "new", amount: "300000", sealed: "sealed" });
  const id = await opened(row);
  await settle(id, 300000);
  await settle(id, 300000);
  const [receipt, ...more] = await receipts();
  expect(more).toEqual([]);
  expect(receipt).toMatchObject({
    id, amount_paise: "300000", balance_paise: "300000", method: "upi", reference: "pay_1", receipt_no: "A1-R0001",
    received_by: null, received_by_name: "Online payment",
  });
  expect(await online(id)).toMatchObject({ status: "paid", problem: null });
  // The next instalment comes after that, and the whole balance is the same amount.
  expect((await start(admission)).amount).toBe("300000");
});

test("the whole balance can be paid, and an open link is given again instead of a second one", async () => {
  await connect();
  const admission = await owingStudent();
  const id = await opened(await start(admission, true));
  expect(await start(admission, true)).toMatchObject({ id, status: "open", same: true, amount: "600000", url: "https://rzp.io/x" });
  // Another amount needs the open link closed first.
  expect(await start(admission, false)).toMatchObject({ id, status: "open", same: false });
  await keep(null, "select close_online_payment($1)", [id]);
  expect(await start(admission, false)).toMatchObject({ status: "new", amount: "300000" });
  await expect(start(admission, false)).rejects.toThrow("link_in_progress");
});

test("only the student and the branch's managers can start a payment, and test keys are for staff", async () => {
  const admission = await owingStudent();
  await expect(start(admission)).rejects.toThrow("not_connected");
  await connect("rzp_test_abcdef123");
  await expect(start(admission)).rejects.toThrow("not_connected");
  for (const who of ["studentA2", "teacherA1", "adminA2", "ownerB", "outsider"]) {
    await expect(start(admission, false, who), who).rejects.toThrow("insufficient_privilege");
  }
  expect(await start(admission, false, "adminA1")).toMatchObject({ status: "new" });
  const takes = async (who: string) =>
    (await keep<{ yes: boolean }>(who, "select takes_online_payments($1) as yes", [p.instituteA]))[0].yes;
  expect(await takes("studentA1")).toBe(false);
  await keep("ownerA", "update payment_settings set key_id = 'rzp_live_abcdef123'");
  expect(await takes("studentA1")).toBe(true);
  expect(await takes("ownerB")).toBe(false);
});

test("money that no longer fits the fees is kept for staff to sort out", async () => {
  await connect();
  const admission = await owingStudent([[today, 200000]]);
  const id = await opened(await start(admission));
  await keep("adminA1", "insert into payments (institute_id, branch_id, admission_id, amount_paise, method, paid_on) values ($1, $2, $3, 150000, 'cash', $4)",
    [p.instituteA, p.branchA1, admission, today]);
  const [claimed] = await keep<{ unwanted: boolean }>(null, "select * from claim_online_payments(5, $1)", [id]);
  expect(claimed.unwanted).toBe(true);
  await settle(id, 200000);
  expect(await receipts()).toHaveLength(1);
  expect(await online(id)).toMatchObject({ status: "paid", problem: "more_than_due" });
  await keep("adminA2", "select sort_online_payment($1)", [id]);
  expect((await online(id)).sorted_at).toBeNull();
  await keep("adminA1", "select sort_online_payment($1)", [id]);
  expect((await online(id)).sorted_by).toBe("adminA1");
});

test("a wrong amount is refused", async () => {
  await connect();
  const id = await opened(await start(await owingStudent()));
  await expect(settle(id, 100)).rejects.toThrow("wrong_amount");
  expect(await receipts()).toEqual([]);
});

test("open links are checked often at first, then less, and never by two at once", async () => {
  await connect();
  const id = await opened(await start(await owingStudent()));
  const claim = async (after: string) =>
    (await keep<{ id: string }>(null, "select id from claim_online_payments(5, null, now() + $1::interval)", [after])).length;
  expect(await claim("0")).toBe(0);
  expect(await claim("2 minutes")).toBe(1);
  expect(await claim("2 minutes")).toBe(0);
  expect(await claim("3 hours")).toBe(1);
  expect(await claim("3 hours 5 minutes")).toBe(0);
  await p.owner.query("update online_payments set checked_at = now()");
  expect(await keep(null, "select id from claim_online_payments(5, $1)", [id])).toEqual([]);
  // A changed account shows, so that the app does not ask the wrong one for ever.
  await keep("ownerA", "update payment_settings set key_id = 'rzp_live_another1'");
  const [row] = await keep(null, "select old_key, key_id from claim_online_payments(5, null, now() + interval '2 days')");
  expect(row).toEqual({ old_key: "rzp_live_abcdef123", key_id: "rzp_live_another1" });
});

test("nobody can read a saved secret, change a payment by hand, or see another branch's payments", async () => {
  await connect();
  const id = await opened(await start(await owingStudent()));
  await expect(p.count("ownerA", "select sealed from payment_secrets")).rejects.toThrow("permission denied");
  await expect(p.count("ownerA", "update online_payments set status = 'paid'")).rejects.toThrow("permission denied");
  await expect(p.count("ownerA", "update subscriptions set until = '2099-01-01'")).rejects.toThrow("permission denied");
  const sees = (who: string) => p.count(who, "select 1 from online_payments where id = $1", [id]);
  expect(await Promise.all(["ownerA", "adminA1", "studentA1"].map(sees))).toEqual([1, 1, 1]);
  expect(await Promise.all(["adminA2", "teacherA1", "studentA2", "ownerB"].map(sees))).toEqual([0, 0, 0, 0]);
  const { rows } = await p.owner.query("select changes::text from audit_log");
  expect(rows.map((row) => row.changes).join()).not.toContain("sealed");
});

// Subscriptions -----------------------------------------------------------------------

const addPlan = async (name: string, limit: number, monthly: number, yearly: number | null = null) =>
  (await p.owner.query("insert into plans (name, student_limit, monthly_paise, yearly_paise) values ($1, $2, $3, $4) returning id", [name, limit, monthly, yearly]))
    .rows[0].id as string;
const subscribe = (fields: string) => p.owner.query(`update subscriptions set ${fields} where institute_id = $1`, [p.instituteA]);
const subscription = async () =>
  (await p.owner.query("select plan_id, student_limit, until::text from subscriptions where institute_id = $1", [p.instituteA])).rows[0];
const buy = async (plan: string, months = 1, who = "ownerA") => {
  const [row] = await keep<Started>(who, "select * from start_subscription_payment($1, $2, $3)", [p.instituteA, plan, months]);
  await settle(await opened(row), Number(row.amount));
};

test("a new institute starts with the trial that Inveon has set", async () => {
  await p.owner.query("update trial_settings set days = 10, student_limit = 7");
  await p.addUser("ownerC");
  const id = await p.createInstitute("ownerC", "c");
  const { rows } = await p.owner.query("select plan_id, student_limit, until::text from subscriptions where institute_id = $1", [id]);
  expect(rows).toEqual([{ plan_id: null, student_limit: 7, until: daysFrom(10) }]);
});

test("no limit applies before Inveon has a plan", async () => {
  await subscribe(`student_limit = 1, until = '2020-01-01'`);
  await admit({}, "adminA1");
});

test("a full plan refuses new students, and leaving makes room", async () => {
  // Institute A already has two students with a login.
  await addPlan("Small", 3, 50000);
  await subscribe("student_limit = 3");
  const first = await admit({}, "adminA1");
  // The same person on a second course counts once.
  await admit({ name: "ASHA", phone: "+91 98765 43210" }, "adminA1");
  await expect(admit({ name: "Ben" }, "adminA1")).rejects.toThrow("student_limit");
  await expect(p.as("adminA1", (db) => p.invite(db, "adminA1", "new", "student", p.instituteA, p.branchA1, "t1"))).rejects.toThrow("student_limit");
  await p.as("adminA1", (db) => p.invite(db, "adminA1", "new", "teacher", p.instituteA, p.branchA1, "t2"));

  await keep("adminA1", "update admissions set left_on = $1", [today]);
  const ben = await admit({ name: "Ben", email: "ben@example.com" }, "adminA1");
  // Inviting someone who was admitted adds nobody.
  await p.as("adminA1", (db) => p.invite(db, "adminA1", "ben", "student", p.instituteA, p.branchA1, "t3"));
  await expect(keep("adminA1", "update admissions set left_on = null where id = $1", [first])).rejects.toThrow("student_limit");

  await keep("adminA1", "update memberships set status = 'suspended' where user_id = 'studentA1'");
  await keep("adminA1", "update admissions set left_on = null where id = $1", [first]);
  await expect(keep("adminA1", "update memberships set status = 'active' where user_id = 'studentA1'")).rejects.toThrow("student_limit");
  await keep("adminA1", "update admissions set left_on = $1 where id = $2", [today, ben]);
  await keep("adminA1", "update memberships set status = 'active' where user_id = 'studentA1'");
});

test("two people cannot take the last place at the same moment", async () => {
  await addPlan("Small", 3, 50000);
  await subscribe("student_limit = 3");
  const results = await Promise.allSettled([
    admit({ name: "Ben" }, "adminA1"), admit({ name: "Chitra", branch_id: p.branchA2 }, "adminA2"),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
});

test("after the end nobody can be added, but daily work goes on", async () => {
  const admission = await owingStudent();
  await addPlan("Small", 500, 50000);
  await subscribe(`until = '${daysFrom(0)}'`);
  await admit({ name: "Ben" }, "adminA1");
  await subscribe(`until = '${daysFrom(-1)}'`);
  await expect(admit({ name: "Chitra" }, "adminA1")).rejects.toThrow("subscription_ended");
  await keep("adminA1", "insert into payments (institute_id, branch_id, admission_id, amount_paise, method, paid_on) values ($1, $2, $3, 1000, 'cash', $4)",
    [p.instituteA, p.branchA1, admission, today]);
});

test("paying starts the plan, renews it, and carries unused days over by their value", async () => {
  const small = await addPlan("Small", 50, 100000, 1000000);
  const large = await addPlan("Large", 500, 400000);
  const after = async (from: string, months: number, extra: number) =>
    (await p.owner.query("select (($1::date + make_interval(months => $2))::date - 1 + $3::int)::text as day", [from, months, extra])).rows[0].day;

  await subscribe(`until = '${daysFrom(4)}'`); // Five days of the trial are left, counting today.
  await buy(small);
  const first = await after(today, 1, 5);
  expect(await subscription()).toEqual({ plan_id: small, student_limit: 50, until: first });

  await buy(small, 12);
  const second = await after(new Date(Date.parse(first) + 86_400_000).toISOString().slice(0, 10), 12, 0);
  expect((await subscription()).until).toBe(second);

  // Eight days of the small plan are worth two days of the large one.
  await subscribe(`until = '${daysFrom(7)}', monthly_paise = 100000`);
  await buy(large);
  expect(await subscription()).toEqual({ plan_id: large, student_limit: 500, until: await after(today, 1, 2) });

  // After the end it starts today again.
  await subscribe(`until = '${daysFrom(-40)}'`);
  await buy(large);
  expect((await subscription()).until).toBe(await after(today, 1, 0));
});

test("only the owner buys, only open plans, and never one that is too small", async () => {
  const tiny = await addPlan("Tiny", 1, 1000);
  const small = await addPlan("Small", 50, 100000);
  await expect(buy(small, 1, "adminA1")).rejects.toThrow("insufficient_privilege");
  await expect(buy(small, 1, "ownerB")).rejects.toThrow("insufficient_privilege");
  await expect(buy(small, 12)).rejects.toThrow("plan_not_open");
  await expect(buy(tiny)).rejects.toThrow("plan_too_small");
  await p.owner.query("update plans set is_active = false");
  await expect(buy(small)).rejects.toThrow("plan_not_open");
});

test("only Inveon's staff see the institutes and set plans, and each visit is on record", async () => {
  await expect(p.count("ownerA", "select * from inveon_institutes('', 10, 0)")).rejects.toThrow("insufficient_privilege");
  await expect(p.count("ownerA", "select * from inveon_open_institute($1)", [p.instituteA])).rejects.toThrow("insufficient_privilege");
  await expect(p.count("ownerA", "select inveon_set_subscription($1, null, 999, '2099-01-01', null)", [p.instituteA])).rejects.toThrow("insufficient_privilege");
  await expect(p.count("ownerA", "insert into plans (name, student_limit, monthly_paise) values ('Mine', 9, 100)")).rejects.toThrow("row-level security");
  await expect(p.count("ownerA", "insert into inveon_staff (user_id) values ('ownerA')")).rejects.toThrow("permission denied");

  await p.owner.query("insert into inveon_staff (user_id) values ('outsider')");
  await keep("outsider", "insert into plans (name, student_limit, monthly_paise) values ('Small', 50, 100000)");
  const list = await keep<{ name: string; students: number }>("outsider", "select * from inveon_institutes('INSTITUTE A', 10, 0)");
  expect(list).toMatchObject([{ name: "Institute a", students: 2 }]);
  for (let visit = 0; visit < 2; visit++) await keep("outsider", "select * from inveon_open_institute($1)", [p.instituteA]);
  await keep("outsider", "select inveon_set_subscription($1, (select id from plans), 60, $2, 'Bank transfer 12')", [p.instituteA, daysFrom(365)]);
  expect(await subscription()).toMatchObject({ student_limit: 60, until: daysFrom(365) });
  const seen = await keep<{ entity_type: string }>("ownerA", "select entity_type, actor_name, subject from audit_entries order by id");
  expect(seen).toEqual([
    { entity_type: "support_visit", actor_name: "outsider", subject: null },
    { entity_type: "subscription", actor_name: "outsider", subject: "Small" },
  ]);
  // Being staff gives no way into an institute's own data.
  for (const table of ["institutes", "admissions", "memberships", "payments", "messages"]) {
    expect(await p.count("outsider", `select 1 from ${table}`), table).toBe(0);
  }
});

test("owners get an email a week before, a day before and after the end, once each", async () => {
  const noon = (day: string) => `${day}T06:30:00Z`;
  const notices = async (day: string) => {
    await keep(null, "select queue_subscription_notices($1)", [noon(day)]);
    await keep(null, "select queue_subscription_notices($1)", [noon(day)]);
    return (await p.owner.query("select recipient, details->>'ended' as ended from messages where institute_id = $1 order by created_at", [p.instituteA])).rows;
  };
  const end = daysFrom(30);
  expect(await notices(daysFrom(23))).toEqual([]);
  await addPlan("Small", 50, 100000);
  expect(await notices(daysFrom(22))).toEqual([]);
  expect(await notices(daysFrom(23))).toEqual([{ recipient: "ownerA@example.com", ended: "false" }]);
  expect(await notices(daysFrom(29))).toHaveLength(2);
  expect(await notices(end)).toHaveLength(2);
  expect((await notices(daysFrom(31)))[2]).toEqual({ recipient: "ownerA@example.com", ended: "true" });
});
