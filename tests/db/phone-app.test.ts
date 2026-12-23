import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createPeople } from "./people";

type People = Awaited<ReturnType<typeof createPeople>>;
let p: People;

const TOKEN = "ExponentPushToken[abc]";
beforeAll(async () => {
  p = await createPeople();
}, 30_000);
afterAll(() => p.close());
beforeEach(() => p.owner.query("truncate push_devices, messages, admissions cascade"));

const save = (user: string | null, token = TOKEN) =>
  p.as(user, (db) => db.query("select save_push_device($1, 'android')", [token]), true);
const devices = async () => (await p.owner.query("select user_id, token from push_devices order by token")).rows;
const write = (fields: Record<string, unknown>) => {
  const all = {
    institute_id: p.instituteA, branch_id: p.branchA1, kind: "call_list", channel: "email", recipient: "adminA1@example.com",
    name: "Asha", dedupe_key: "calls:1", ...fields,
  };
  return p.owner.query(
    `insert into messages (${Object.keys(all)}) values (${Object.keys(all).map((_, i) => `$${i + 1}`)})`, Object.values(all),
  );
};
const pushes = async () =>
  (await p.owner.query("select id, user_id, dedupe_key, recipient from messages where channel = 'push'")).rows;

test("a phone belongs to whoever signed in last, and only they can forget it", async () => {
  await save("studentA1");
  await save("teacherA1");
  expect(await devices()).toEqual([{ user_id: "teacherA1", token: TOKEN }]);
  expect(await p.count("studentA1", "select * from push_devices")).toBe(0);
  expect(await p.count("teacherA1", "select * from push_devices")).toBe(1);
  await p.as("studentA1", (db) => db.query("select forget_push_device($1)", [TOKEN]), true);
  expect(await devices()).toHaveLength(1);
  await p.as("teacherA1", (db) => db.query("select forget_push_device($1)", [TOKEN]), true);
  expect(await devices()).toEqual([]);
  await expect(save(null)).rejects.toThrow();
  await expect(save("teacherA1", "https://example.com")).rejects.toThrow();
  await expect(p.as("teacherA1", (db) => db.query("insert into push_devices (user_id, token, platform) values ('x', 'y', 'ios')"))).rejects.toThrow();
});

test("only the ten latest phones of a person are kept", async () => {
  for (let i = 0; i < 12; i++) await save("studentA1", `ExponentPushToken[${i}]`);
  expect(await devices()).toHaveLength(10);
});

test("a reminder also goes to the phone, once, and only for people with the app", async () => {
  await write({});
  expect(await pushes()).toEqual([]);

  await save("adminA1");
  await write({ dedupe_key: "calls:2:email" });
  await write({ dedupe_key: "calls:2:whatsapp", channel: "whatsapp", recipient: "9876543210" });
  await write({ kind: "test", dedupe_key: "test:1" });
  const [push, ...others] = await pushes();
  expect(others).toEqual([]);
  expect(push).toMatchObject({ user_id: "adminA1", dedupe_key: "calls:2:push" });

  const find = () => p.as(null, async (db) => (await db.query("select * from message_devices($1)", [push.id])).rows);
  expect(await find()).toEqual([]);
  await p.owner.query("update messages set status = 'sending' where id = $1", [push.id]);
  expect(await find()).toEqual([{ token: TOKEN }]);
  await p.as(null, (db) => db.query("select drop_push_device($1, $2)", [push.id, TOKEN]), true);
  expect(await devices()).toEqual([]);
});

test("a student's reminder finds the phone through the admission", async () => {
  const course = (await p.owner.query("insert into courses (institute_id, name) values ($1, 'Python') returning id", [p.instituteA])).rows[0].id;
  const member = (await p.owner.query("select id from memberships where user_id = 'studentA1'")).rows[0].id;
  const admission = (
    await p.owner.query(
      `insert into admissions (institute_id, branch_id, course_id, name, phone, email, admitted_on, membership_id, admission_no, number)
       values ($1, $2, $3, 'Asha', '9876543210', 'parent@example.com', '2026-12-01', $4, '', 0) returning id`,
      [p.instituteA, p.branchA1, course, member],
    )
  ).rows[0].id;
  await save("studentA1");
  await write({ kind: "fee_due", admission_id: admission, recipient: "parent@example.com", dedupe_key: "fee:1:email" });
  expect(await pushes()).toMatchObject([{ user_id: "studentA1", dedupe_key: "fee:1:push" }]);
});

test("deleting an account removes the login and leaves the institute's records", async () => {
  const remove = (user: string | null) => p.as(user, (db) => db.query("select delete_my_account()"), true);
  await expect(remove(null)).rejects.toThrow();
  await expect(remove("ownerA")).rejects.toThrow("only_owner");

  await save("studentA2");
  await p.owner.query("insert into auth.session (id, expires_at, token, user_id) values ('s', now() + interval '1 day', 't', 'studentA2')");
  await p.owner.query("insert into auth.account (id, account_id, provider_id, user_id, password) values ('a', 'studentA2', 'credential', 'studentA2', 'x')");
  await remove("studentA2");
  expect(await devices()).toEqual([]);
  const { rows } = await p.owner.query(
    `select u.name, u.email, m.status, (select count(*)::int from auth.session where user_id = u.id) as sessions,
            (select count(*)::int from auth.account where user_id = u.id) as accounts
     from auth."user" u join memberships m on m.user_id = u.id where u.id = 'studentA2'`,
  );
  expect(rows).toEqual([
    { name: "Deleted account", email: "deleted-studentA2@deleted.invalid", status: "suspended", sessions: 0, accounts: 0 },
  ]);
  expect(await p.count("studentA2", "select * from institutes")).toBe(0);

  // An owner who is alone may leave.
  await p.owner.query("update memberships set status = 'suspended' where user_id = 'teacherB1'");
  await remove("ownerB");
  expect(await p.count("ownerB", "select * from institutes")).toBe(0);
});
