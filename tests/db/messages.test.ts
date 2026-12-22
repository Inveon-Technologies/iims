import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createPeople } from "./people";

type People = Awaited<ReturnType<typeof createPeople>>;
let p: People;
let course: string;

// 10:00 in India on 4 January 2027.
const MORNING = "2027-01-04T04:30:00Z";
const DAY = "2027-01-04";

beforeAll(async () => {
  p = await createPeople();
  course = (await p.owner.query("insert into courses (institute_id, name) values ($1, 'Python') returning id", [p.instituteA])).rows[0].id;
}, 30_000);
afterAll(() => p.close());
beforeEach(() =>
  p.owner.query("truncate audit_log, messages, message_settings, whatsapp_tokens, fee_plans, payments, admissions, class_sessions, batches, enquiries cascade"),
);

const turnOn = (fields: Record<string, unknown> = {}) => {
  const all: Record<string, unknown> = { fee_days: [-3, 0, 7], missed_class: true, call_list: true, ...fields };
  const names = Object.keys(all);
  return p.as("ownerA", (db) =>
    db.query(
      `insert into message_settings (institute_id, ${names}) values ($1, ${names.map((_, i) => `$${i + 2}`)})`,
      [p.instituteA, ...Object.values(all)],
    ), true);
};
const connectWhatsapp = async () => {
  await p.as("ownerA", (db) => db.query("insert into whatsapp_tokens (institute_id, sealed) values ($1, 'sealed')", [p.instituteA]), true);
  await p.as("ownerA", (db) => db.query("update message_settings set whatsapp_phone_id = '1234567890'"), true);
};
const admit = async (fields: Record<string, unknown> = {}) => {
  const all: Record<string, unknown> = {
    institute_id: p.instituteA, branch_id: p.branchA1, course_id: course, name: "Asha", phone: "9876543210",
    email: "asha@example.com", admitted_on: "2026-12-01", ...fields,
  };
  const names = Object.keys(all);
  const { rows } = await p.owner.query(
    `insert into admissions (${names}, admission_no, number) values (${names.map((_, i) => `$${i + 1}`)}, '', 0) returning id`,
    Object.values(all),
  );
  return rows[0].id as string;
};
const owe = (admission: string, dueOn: string, amount = 500000) =>
  p.owner.query(
    "insert into fee_plans (institute_id, branch_id, admission_id, total_paise, instalments) values ($1, $2, $3, $4, $5)",
    [p.instituteA, p.branchA1, admission, amount, JSON.stringify([{ due_on: dueOn, amount }])],
  );
const queue = (now = MORNING) => p.as(null, (db) => db.query("select queue_messages($1)", [now]), true);
const written = async () =>
  (await p.owner.query("select kind, channel, recipient, name, details, status, attempts from messages order by kind, channel, recipient")).rows;
const claim = async (now = "2100-01-01") =>
  (await p.as(null, (db) => db.query("select * from claim_messages(10, $1)", [now]), true)).rows;

test("nothing is sent until the owner turns it on", async () => {
  await owe(await admit(), DAY);
  await queue();
  expect(await written()).toEqual([]);
});

test("a fee reminder is written once, on the chosen days only", async () => {
  await turnOn();
  await owe(await admit(), "2027-01-07");
  await owe(await admit({ email: "ben@example.com" }), "2027-01-06");
  await queue("2027-01-04T03:00:00Z"); // 08:30, before the chosen time
  expect(await written()).toEqual([]);
  await queue();
  await queue();
  await p.owner.query("update message_settings set daily_on = null");
  await queue();
  const [only, ...rest] = await written();
  expect(rest).toEqual([]);
  expect(only).toMatchObject({
    kind: "fee_due", channel: "email", recipient: "asha@example.com",
    details: { amount: 500000, due_on: "2027-01-07", overdue: false, has_login: false },
  });
  await queue("2027-01-07T04:30:00Z");
  expect(await written()).toHaveLength(2);
});

test("paid fees, stopped students and people who refused email get no reminder", async () => {
  await turnOn();
  const paid = await admit({ email: "paid@example.com" });
  await owe(paid, DAY);
  await p.as("adminA1", (db) =>
    db.query("insert into payments (institute_id, branch_id, admission_id, amount_paise, method, paid_on) values ($1, $2, $3, 500000, 'cash', '2026-01-01')",
      [p.instituteA, p.branchA1, paid]), true);
  await owe(await admit({ email: "no@example.com", email_ok: false }), DAY);
  const { rows } = await p.owner.query("update memberships set status = 'suspended' where user_id = 'studentA1' returning id");
  await owe(await admit({ email: "stopped@example.com", membership_id: rows[0].id }), DAY);
  await queue();
  await p.owner.query("update memberships set status = 'active' where user_id = 'studentA1'");
  expect(await written()).toEqual([]);
});

test("WhatsApp needs a connected number and the person's agreement, and prefers the parent", async () => {
  await turnOn();
  await owe(await admit({ whatsapp_ok: true, guardian_phone: "9000000001", email: null }), DAY);
  await owe(await admit({ name: "Ben", email: null, guardian_phone: "9000000002" }), DAY);
  await queue();
  expect(await written()).toEqual([]);
  await connectWhatsapp();
  await p.owner.query("update message_settings set daily_on = null");
  await queue();
  expect(await written()).toMatchObject([{ channel: "whatsapp", recipient: "9000000001" }]);
  expect(await claim()).toMatchObject([{ phone_id: "1234567890", sealed: "sealed", slug: "a", institute: "Institute a" }]);
});

test("a missed class is reported after 15 minutes, with the mark as it is then", async () => {
  await turnOn();
  const batch = (await p.owner.query(
    `insert into batches (institute_id, branch_id, course_id, name, starts_on, weekdays, starts_at, ends_at, created_by)
     values ($1, $2, $3, 'Morning', '2026-01-01', '{1}', '09:00', '10:00', 'teacherA1') returning id`,
    [p.instituteA, p.branchA1, course])).rows[0].id;
  const student = (await p.owner.query("select id from memberships where user_id = 'studentA1'")).rows[0].id;
  const c = await p.owner.connect();
  try {
    await c.query("set session_replication_role = replica");
    const session = (await c.query(
      `insert into class_sessions (institute_id, branch_id, batch_id, held_on, opened_by, closed_at)
       values ($1, $2, $3, $4, 'teacherA1', $5) returning id`, [p.instituteA, p.branchA1, batch, DAY, MORNING])).rows[0].id;
    await c.query(
      `insert into attendance (institute_id, branch_id, batch_id, session_id, membership_id, method, status, name, flags)
       values ($1, $2, $3, $4, $5, 'manual', 'absent', 'studentA1', '{}')`, [p.instituteA, p.branchA1, batch, session, student]);
  } finally {
    await c.query("set session_replication_role = origin");
    c.release();
  }
  await queue("2027-01-04T04:40:00Z");
  expect(await written()).toEqual([]);
  await p.owner.query("update attendance set status = 'present'");
  await queue("2027-01-04T04:50:00Z");
  expect(await written()).toEqual([]);
  await p.owner.query("update attendance set status = 'absent'");
  await queue("2027-01-04T04:50:00Z");
  await queue("2027-01-04T04:55:00Z");
  expect(await written()).toMatchObject([{
    kind: "missed_class", channel: "email", recipient: "studentA1@example.com",
    details: { batch: "Morning", held_on: DAY, has_login: true },
  }]);
});

test("calls to make are listed for the branch's own admin, or for the owner", async () => {
  await turnOn();
  await p.owner.query(
    `insert into enquiries (institute_id, branch_id, name, phone, source, next_call_on)
     select $1, $2, 'Lead', '9876543210', 'phone', $3::date + d from unnest(array[-1, 0, 1]) d`, [p.instituteA, p.branchA1, DAY]);
  await queue();
  expect(await written()).toMatchObject([{ kind: "call_list", recipient: "adminA1@example.com", details: { count: 2, branch: "Branch A1" } }]);
});

test("a message is taken by one sender, freed after a crash, and finished once", async () => {
  await p.as("ownerA", (db) => db.query("select send_test_message($1, 'email', null)", [p.instituteA]), true);
  const now = new Date(Date.now() + 1000).toISOString();
  const [message] = await claim(now);
  expect(message).toMatchObject({ kind: "test", recipient: "ownerA@example.com", attempts: 1 });
  expect(await claim(now)).toEqual([]);
  expect(await claim(new Date(Date.now() + 11 * 60_000).toISOString())).toMatchObject([{ id: message.id, attempts: 2 }]);
  const finish = (problem: string | null) =>
    p.as(null, (db) => db.query("select finish_message($1, 'x', $2, null)", [message.id, problem]), true);
  await finish("Refused");
  expect(await written()).toMatchObject([{ status: "failed" }]);
  await p.as("adminA1", (db) => db.query("select retry_message($1)", [message.id]), true);
  expect(await written()).toMatchObject([{ status: "failed" }]);
  await p.as("ownerA", (db) => db.query("select retry_message($1)", [message.id]), true);
  expect(await written()).toMatchObject([{ status: "queued", attempts: 0 }]);
  await claim();
  await p.as(null, (db) => db.query("select finish_message($1, null, 'Busy', '2098-01-01')", [message.id]), true);
  expect(await claim(now)).toEqual([]);
  expect(await claim("2099-01-01")).toMatchObject([{ attempts: 2 }]);
  await finish(null);
  await finish("Late answer");
  expect(await written()).toMatchObject([{ status: "sent" }]);
});

test("only the owner changes settings, nobody reads the token, and branches see their own messages", async () => {
  await turnOn();
  await connectWhatsapp();
  for (const who of ["adminA1", "teacherA1", "studentA1", "ownerB"]) {
    expect(await p.count(who, "select * from message_settings"), who).toBe(0);
    expect(await p.count(who, "update message_settings set call_list = false"), who).toBe(0);
    await expect(p.as(who, (db) => db.query("select send_test_message($1, 'email', null)", [p.instituteA])), who).rejects.toThrow();
  }
  await expect(p.as("ownerA", (db) => db.query("select sealed from whatsapp_tokens"))).rejects.toThrow("permission denied");
  await expect(p.as("ownerA", (db) => db.query("update messages set status = 'sent'"))).rejects.toThrow("permission denied");
  const { rows } = await p.owner.query("select changes::text from audit_log where entity_type = 'message_settings'");
  expect(rows).toHaveLength(2);

  await owe(await admit(), DAY);
  await queue();
  const seen = (who: string) => p.count(who, "select * from messages");
  expect(await Promise.all(["ownerA", "adminA1", "adminA2", "teacherA1", "studentA1", "ownerB"].map(seen))).toEqual([1, 1, 0, 0, 0, 0]);
});

test("test messages are limited", async () => {
  const send = () => p.as("ownerA", (db) => db.query("select send_test_message($1, 'whatsapp', '9876543210')", [p.instituteA]), true);
  for (let i = 0; i < 10; i++) await send();
  await expect(send()).rejects.toThrow("too_many_tests");
});
