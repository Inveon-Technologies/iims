/** Buys courses from the public page, and tries to get a place without paying for it. */
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { addClasses, createPeople } from "./people";

type Row = Record<string, unknown>;
type Started = { id: string; status: string; amount: string; same: boolean };
type Shop = { takes_money: boolean; courses: { code: string; price: number; left: number | null; subjects: unknown[] }[] };
let p: Awaited<ReturnType<typeof createPeople>>;
let member: Record<string, string>;
let batch: string, code: string;

const run = <T extends object = Row>(who: string | null, query: string, values: unknown[] = []) =>
  p.as(who, async (db) => (await db.query<T>(query, values)).rows, true);
const own = async (query: string, values: unknown[] = []) => (await p.owner.query<Row>(query, values)).rows;
const shop = async (slug = "a", one: string | null = null) => (await run<Shop>(null, "select * from get_course_shop($1, $2)", [slug, one]))[0];
const sell = (who: string, id = batch, price = 499900) =>
  run<{ code: string }>(who, "insert into course_sales (institute_id, branch_id, batch_id, price_paise) values ($1, $2, $3, $4) returning code", [p.instituteA, p.branchA1, id, price]);
const start = async (who: string | null, phone = "9876543210") =>
  (await run<Started>(who, "select * from start_course_payment($1, 'Kiran Rao', $2)", [code, phone]))[0];
const open = async (row: Started) => {
  await run(null, "select open_online_payment($1, $2, 'https://rzp.io/x')", [row.id, `plink_${row.id}`]);
  return row.id;
};
const settle = (id: string, amount = 499900) => run(null, "select settle_online_payment($1, $2, 'pay_1', 'upi', now())", [id, amount]);
const places = () => own("select m.user_id from batch_members b join memberships m on m.id = b.membership_id where b.batch_id = $1 and b.is_active and m.role = 'student' order by 1", [batch]);

beforeAll(async () => {
  p = await createPeople();
  ({ member, batch } = await addClasses(p));
  await run("ownerA", "insert into payment_secrets (institute_id, sealed) values ($1, 'sealed')", [p.instituteA]);
  await run("ownerA", "insert into payment_settings (institute_id, key_id) values ($1, 'rzp_live_abcdef123')", [p.instituteA]);
}, 60_000);
afterAll(() => p?.close());
beforeEach(async () => {
  await own("truncate course_sales, online_payments, payments, fee_plans, admissions, messages, audit_log cascade");
  await own("delete from batch_members where membership_id in (select id from memberships where user_id = 'outsider')");
  await own("delete from memberships where user_id = 'outsider'");
  await own("update payment_settings set key_id = 'rzp_live_abcdef123'");
  [{ code }] = await sell("ownerA");
});

test("anyone sees the courses on sale with their syllabus, and nothing of other institutes", async () => {
  const all = await shop();
  expect(all.takes_money).toBe(true);
  expect(all.courses).toMatchObject([{ code, price: 499900, left: null, subjects: [{ name: "Basics", chapters: [{ name: "One", topics: 1 }] }] }]);
  expect((await shop("a", "wrong")).courses).toEqual([]);
  expect((await shop("b")).courses).toEqual([]);
  expect(await shop("nobody")).toBeUndefined();
  await run("adminA1", "update course_sales set is_active = false");
  expect((await shop()).courses).toEqual([]);
  for (const who of [null, "outsider", "teacherA1", "studentA1", "adminA2", "ownerB"]) expect(await p.count(who, "select * from course_sales"), String(who)).toBe(0);
});

test("a buyer gets a login role, a number, the place and one receipt, once the money is there", async () => {
  const row = await start("outsider");
  expect(row).toMatchObject({ status: "new", amount: "499900" });
  const id = await open(row);
  expect(await p.count("outsider", "select * from batches")).toBe(0);
  await settle(id);
  await settle(id);
  expect(await own("select name, phone, email, admission_no, batch_id from admissions")).toEqual([
    { name: "Kiran Rao", phone: "9876543210", email: "outsider@example.com", admission_no: "A1-0001", batch_id: batch },
  ]);
  expect(await own("select id, receipt_no, balance_paise, received_by from payments")).toEqual([{ id, receipt_no: "A1-R0001", balance_paise: "0", received_by: null }]);
  expect(await p.count("outsider", "select * from batches")).toBe(1);
  expect(await p.count("outsider", "select * from payments")).toBe(1);
  await expect(start("outsider")).rejects.toThrow("already_in");
});

test("a student of the branch keeps the same login", async () => {
  await settle(await open(await start("studentA1c")));
  expect(await own("select 1 from memberships where user_id = 'studentA1c'")).toHaveLength(1);
  expect((await places()).map((row) => row.user_id)).toContain("studentA1c");
  await own("delete from batch_members where membership_id = $1 and batch_id = $2", [member.studentA1c, batch]);
});

test("a second click keeps the same payment, and a new price needs a new one", async () => {
  const first = await start("outsider");
  await expect(start("outsider")).rejects.toThrow("link_in_progress");
  await open(first);
  expect(await start("outsider")).toMatchObject({ id: first.id, status: "open", same: true });
  await run("ownerA", "update course_sales set price_paise = 599900");
  expect(await start("outsider")).toMatchObject({ id: first.id, same: false });
  await expect(settle(first.id, 100)).rejects.toThrow("wrong_amount");
});

test("a full course takes nobody new, but someone who has already paid gets the place", async () => {
  await run("ownerA", "update course_sales set places = 3");
  expect((await shop()).courses[0].left).toBe(1);
  const id = await open(await start("outsider"));
  await run("ownerA", "update course_sales set places = 2");
  await expect(start("studentA1c")).rejects.toThrow("course_full");
  await settle(id);
  expect(await places()).toHaveLength(3);
});

test("staff, people whose access was stopped and closed courses are refused", async () => {
  await expect(start("teacherA1")).rejects.toThrow("other_role");
  await own("update memberships set status = 'suspended' where user_id = 'studentA1c'");
  await expect(start("studentA1c")).rejects.toThrow("other_role");
  await own("update memberships set status = 'active' where user_id = 'studentA1c'");
  await expect(start(null)).rejects.toThrow("insufficient_privilege");
  await expect(start("unverified")).rejects.toThrow("insufficient_privilege");
  await own("update payment_settings set key_id = 'rzp_test_abcdef123'");
  expect((await shop()).takes_money).toBe(false);
  await expect(start("outsider")).rejects.toThrow("not_connected");
  await run("ownerA", "update course_sales set is_active = false");
  await expect(start("outsider")).rejects.toThrow("course_not_open");
});

test("money of someone who cannot be added is kept for the office to sort out", async () => {
  const id = await open(await start("studentA1c"));
  await own("update memberships set status = 'suspended' where user_id = 'studentA1c'");
  await settle(id);
  expect(await own("select status, problem, admission_id from online_payments")).toEqual([{ status: "paid", problem: "no_place", admission_id: null }]);
  expect(await own("select 1 from admissions")).toHaveLength(0);
  expect(await p.count("adminA1", "select * from online_payments where problem is not null")).toBe(1);
  await own("update memberships set status = 'active' where user_id = 'studentA1c'");
});

test("a link goes when the sale ends or the office has added the student", async () => {
  const id = await open(await start("outsider"));
  const claim = async () => (await run<{ unwanted: boolean; sealed: string }>(null, "select * from claim_online_payments(5, $1, now() + interval '1 minute')", [id]))[0];
  expect(await claim()).toMatchObject({ unwanted: false, sealed: "sealed" });
  await run("ownerA", "update course_sales set is_active = false");
  await own("update online_payments set checked_at = null");
  expect(await claim()).toMatchObject({ unwanted: true });
});

test("only the owner and the admin of the branch sell", async () => {
  await own("truncate course_sales, audit_log");
  for (const who of ["teacherA1", "studentA1", "adminA2", "ownerB"]) await expect(sell(who), who).rejects.toThrow("row-level security");
  await sell("adminA1");
  expect(await own("select entity_type, subject from audit_log where entity_type = 'course_sale'")).toEqual([{ entity_type: "course_sale", subject: "Morning" }]);
});
