/** Checks what a month is worth by hour, class and share of fees, and tries to misuse leave, advances and part payments. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createPeople } from "./people";

type Row = Record<string, unknown>;
type Item = { kind: string; quantity?: number; amount: number };
let p: Awaited<ReturnType<typeof createPeople>>;
let member: Record<string, string>;
let batch: string, course: string;

const run = (who: string | null, query: string, values: unknown[] = []) =>
  p.as(who, async (db) => (await db.query<Row>(query, values)).rows, true);
const own = async (query: string, values: unknown[] = []) => (await p.owner.query<Row>(query, values)).rows;
const setPay = (monthly: number, hour = 0, each = 0, percent = 0, who = "ownerA", person = "teacherA1") =>
  run(who, "select set_staff_pay($1, $2, $3, $4, $5, $6)", [member[person], monthly, hour, each, percent, JSON.stringify([{ branch_id: p.branchA1, percent: 100 }])]);
const prepare = (month: string) => run("ownerA", "select prepare_salaries($1, $2)", [p.instituteA, month]);
const draft = async (month: string) => {
  const [row] = await own("select * from salaries where month = $1 and status = 'draft'", [month]);
  return row as Row & { id: string; basis: Item[]; net_paise: string };
};
const pay = async (month: string, now?: number) => {
  const { id, net_paise: net } = await draft(month);
  await run("ownerA", "select pay_salary($1, $2, $3, $4, 'cash', null)", [id, net, now ?? net, month]);
  return id;
};
const amounts = (basis: Item[]) => Object.fromEntries(basis.map((item) => [item.kind, item.amount]));
const punch = (day: string, times: [kind: string, time: string][], status = "approved") =>
  Promise.all(times.map(([kind, time]) => own(
    `insert into staff_punches (institute_id, branch_id, membership_id, kind, method, status, punched_at, day, name, flags)
     values ($1, $2, $3, $4, 'manual', $5, $6::timestamp at time zone 'Asia/Kolkata', $7, 'x', '{}')`,
    [p.instituteA, p.branchA1, member.teacherA1, kind, status, `${day} ${time}`, day],
  )));
const advance = (amount: number, monthly: number | null, on: string, who = "ownerA", id: string = randomUUID()) =>
  run(who, "select give_advance($1, $2, $3, $4, $5, 'cash', null, null)", [id, member.teacherA1, amount, monthly, on]).then(() => id);
const askLeave = (from: string, to = from, half = false, who = "teacherA1") =>
  run(who, "select ask_leave($1, $2, $3, $4, 'Family')", [member[who], from, to, half]);

beforeAll(async () => {
  p = await createPeople();
  member = Object.fromEntries((await own("select id, user_id from memberships")).map((row) => [row.user_id, row.id])) as Record<string, string>;
  course = (await own("insert into courses (institute_id, name) values ($1, 'Python') returning id", [p.instituteA]))[0].id as string;
  batch = (await own(
    `insert into batches (institute_id, branch_id, course_id, name, starts_on, weekdays, starts_at, ends_at, created_by)
     values ($1, $2, $3, 'Morning', '2026-01-01', '{1}', '09:00', '10:00', 'teacherA1') returning id`, [p.instituteA, p.branchA1, course],
  ))[0].id as string;
  for (const who of ["teacherA1", "studentA1"]) {
    await own("insert into batch_members (institute_id, branch_id, batch_id, membership_id) values ($1, $2, $3, $4) on conflict do nothing", [p.instituteA, p.branchA1, batch, member[who]]);
  }
  // The checks on time and place of a real punch are tested elsewhere. Here only the sums matter.
  await own("alter table staff_punches disable trigger user");
  await own("alter table class_sessions disable trigger user");
  await own("alter table payments disable trigger user");
}, 60_000);
afterAll(() => p?.close());
beforeEach(async () => {
  await own("truncate salaries, staff_pay, staff_advances, leave_requests, staff_punches, class_sessions, refunds, payments, fee_plans, admissions, audit_log cascade");
});

test("hours are counted from approved pairs of times, to the minute", async () => {
  await setPay(0, 30000);
  await punch("2026-10-01", [["in", "09:00"], ["in", "09:05"], ["out", "12:20"], ["out", "13:00"], ["in", "14:00"], ["out", "15:00"]]);
  await punch("2026-10-02", [["in", "09:00"]]);
  await punch("2026-10-03", [["in", "09:00"], ["out", "18:00"]], "waiting");
  await punch("2026-11-01", [["in", "09:00"], ["out", "10:00"]]);
  await prepare("2026-10-15");
  // 3 h 20 min and 1 h, at ₹300 an hour.
  expect((await draft("2026-10-01")).basis).toEqual([{ kind: "hours", quantity: 260, rate: 30000, amount: 130000 }]);
});

test("classes count when attendance was finished, and a draft can be worked out again", async () => {
  await setPay(100000, 0, 25000);
  const session = (day: string, closed: boolean, by = "teacherA1") =>
    own("insert into class_sessions (institute_id, branch_id, batch_id, held_on, opened_by, closed_at) values ($1, $2, $3, $4, $5, $6)", [p.instituteA, p.branchA1, batch, day, by, closed ? new Date() : null]);
  await session("2026-10-01", true);
  await session("2026-10-02", false);
  await session("2026-10-03", true, "ownerA");
  await prepare("2026-10-01");
  const { id, net_paise: net } = await draft("2026-10-01");
  expect(net).toBe("125000");
  await run("ownerA", "select change_salary($1, $2)", [id, JSON.stringify([{ label: "Bonus", amount: 5000 }])]);
  await session("2026-10-04", true);
  expect((await run("ownerA", "select classes, is_old from get_salary_facts($1)", [id]))[0]).toEqual({ classes: 2, is_old: true });
  await expect(run("teacherA1", "select refresh_salary($1)", [id])).rejects.toThrow(/privilege/);
  await expect(run("adminA2", "select * from get_salary_facts($1)", [id])).rejects.toThrow(/privilege/);
  await run("ownerA", "select refresh_salary($1)", [id]);
  expect((await draft("2026-10-01")).net_paise).toBe("155000");
  expect((await run("ownerA", "select is_old from get_salary_facts($1)", [id]))[0].is_old).toBe(false);
});

test("a share of fees counts only own students, without GST, refunds and cancelled receipts", async () => {
  await setPay(0, 0, 0, 12.5);
  const admit = async (name: string, values: { batch?: string; member?: string } = {}) => {
    const [{ id }] = await own(
      `insert into admissions (institute_id, branch_id, course_id, batch_id, membership_id, name, phone, admitted_on, admission_no, number)
       values ($1, $2, $3, $4, $5, $6, '9876543210', '2026-01-01', '', 0) returning id`,
      [p.instituteA, p.branchA1, course, values.batch ?? null, values.member ?? null, name],
    );
    return id as string;
  };
  let number = 0;
  const receipt = async (admission: string, amount: number, { day = "2026-10-05", taxable = null as number | null, cancelled = false } = {}) => {
    const id = randomUUID();
    await own(
      `insert into payments (id, institute_id, branch_id, admission_id, amount_paise, method, paid_on, number, receipt_no, student_name, course_name, balance_paise,
         received_by_name, taxable_paise, cancel_reason, cancelled_by, cancelled_at)
       values ($1, $2, $3, $4, $5, 'cash', $6, $7::int, $7::int::text, 'x', 'x', 0, 'x', $8, $9, $10, $11)`,
      [id, p.instituteA, p.branchA1, admission, amount, day, ++number, taxable, cancelled ? "Wrong" : null, cancelled ? "ownerA" : null, cancelled ? new Date() : null],
    );
    return id;
  };
  const joined = await admit("Joined", { member: member.studentA1 });
  const waiting = await admit("Waiting", { batch });
  const other = await admit("Other");
  await receipt(joined, 118000, { taxable: 100000 });
  await receipt(joined, 7000, { cancelled: true });
  await receipt(joined, 5000, { day: "2026-11-01" });
  await receipt(other, 900000);
  const refunded = await receipt(waiting, 60000);
  await own(
    `insert into refunds (institute_id, branch_id, admission_id, payment_id, amount_paise, reason, lowers_fees, refunded_on, method, number, refund_no, student_name, status, made_by, made_by_name)
     values ($1, $2, $3, $4, 20000, 'Left', false, '2026-10-20', 'cash', 1, 'C1', 'x', 'done', 'ownerA', 'x')`,
    [p.instituteA, p.branchA1, waiting, refunded],
  );
  await prepare("2026-10-01");
  expect((await draft("2026-10-01")).basis).toEqual([{ kind: "fees", quantity: 140000, rate: 12.5, amount: 17500 }]);
});

test("unpaid leave lowers the monthly pay by the days of that month, and paid leave does not", async () => {
  const [{ today }] = await own("select (now() at time zone 'Asia/Kolkata')::date::text as today");
  const month = `${String(today).slice(0, 7)}-01`;
  const day = String(today);
  await setPay(3100000);
  await askLeave(day, day, true);
  await expect(askLeave(day)).rejects.toThrow("leave_twice");
  await expect(askLeave("2020-01-01")).rejects.toThrow("leave_too_old");
  await expect(run("teacherA1", "select ask_leave($1, $2, $2, false, 'x y')", [member.adminA1, day])).rejects.toThrow(/privilege/);
  await expect(askLeave(day, day, false, "studentA1")).rejects.toThrow(/privilege/);
  const [{ id }] = await own("select id from leave_requests");
  const decide = (who: string, status: string) => run(who, "select decide_leave($1, $2)", [id, status]);
  for (const who of ["teacherA1", "adminA2", "ownerB"]) await expect(decide(who, "paid"), who).rejects.toThrow(/privilege/);
  await expect(decide("adminA1", "withdrawn")).rejects.toThrow(/privilege/);
  await decide("adminA1", "paid");
  await expect(decide("teacherA1", "withdrawn")).rejects.toThrow("leave_changed");
  await prepare(month);
  expect(amounts((await draft(month)).basis)).toEqual({ monthly: 3100000 });
  await decide("adminA1", "unpaid");
  await run("ownerA", "select refresh_salary($1)", [(await draft(month)).id]);
  const [{ days }] = await own("select extract(day from $1::date + interval '1 month' - interval '1 day')::int as days", [month]);
  expect((await draft(month)).basis[1]).toEqual({ kind: "leave", quantity: 0.5, amount: -Math.round((3100000 * 0.5) / Number(days)) });
  for (const [who, seen] of [["teacherA1", 1], ["adminA1", 1], ["ownerA", 1], ["adminA2", 0], ["studentA1", 0], ["ownerB", 0]] as const) {
    expect(await p.count(who, "select 1 from leave_requests"), who).toBe(seen);
  }
});

test("an advance is taken back month by month, in order, and never more than was given or earned", async () => {
  await expect(advance(1000, null, "2026-07-01")).rejects.toThrow("no_pay");
  await setPay(100000);
  for (const who of ["teacherA1", "adminA2", "ownerB"]) await expect(advance(1000, null, "2026-07-01", who), who).rejects.toThrow(/privilege/);
  await expect(advance(1000, null, "2999-01-01")).rejects.toThrow("paid_in_future");
  const first = await advance(50000, 30000, "2026-07-05");
  await advance(50000, 30000, "2026-07-05", "ownerA", first);
  await advance(250000, null, "2026-08-10");
  const taken: number[] = [];
  for (const month of ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01"]) {
    await prepare(month);
    taken.push(amounts((await draft(month)).basis).advance ?? 0);
    await pay(month);
  }
  // August: 20,000 paise are left of the first and the second takes all that remains of the salary.
  expect(taken).toEqual([-30000, -100000, -100000, -70000]);
  expect(await run("ownerA", "select given_paise, open_paise from advance_balances")).toEqual([{ given_paise: "300000", open_paise: "0" }]);
  await expect(run("ownerA", "select cancel_advance($1, 'Mistake')", [first])).rejects.toThrow("advance_used");
  expect(await p.count("teacherA1", "select 1 from staff_advances")).toBe(2);
  expect(await p.count("adminA2", "select 1 from staff_advances")).toBe(0);
});

test("the rest of a part payment moves to the next salary once", async () => {
  await setPay(100000);
  await prepare("2026-09-01");
  const { id } = await draft("2026-09-01");
  for (const wrong of [0, 100001, -5, null]) {
    await expect(run("ownerA", "select pay_salary($1, 100000, $2, '2026-09-30', 'cash', null)", [id, wrong]), String(wrong)).rejects.toThrow("pay_wrong");
  }
  await pay("2026-09-01", 40000);
  expect((await own("select net_paise, later_paise, shares -> 0 ->> 'amount' as part from salaries where id = $1", [id]))[0]).toEqual({ net_paise: "40000", later_paise: "60000", part: "40000" });
  await prepare("2026-10-01");
  expect(amounts((await draft("2026-10-01")).basis)).toEqual({ monthly: 100000, pending: 60000 });
  await expect(run("ownerA", "select cancel_salary($1, 'Wrong')", [id])).rejects.toThrow("rest_used");
  await pay("2026-10-01");
  await prepare("2026-11-01");
  expect(amounts((await draft("2026-11-01")).basis)).toEqual({ monthly: 100000 });
});

test("someone who works for every branch is paid only by the owner", async () => {
  const [{ id }] = await own("insert into memberships (institute_id, user_id, role, areas) values ($1, 'outsider', 'team', '{salaries}') returning id", [p.instituteA]);
  member.outsider = id as string;
  await expect(setPay(5000, 0, 0, 0, "adminA1", "outsider")).rejects.toThrow(/privilege/);
  await expect(setPay(5000, 0, 0, 0, "outsider", "outsider")).rejects.toThrow(/privilege/);
  await setPay(5000, 0, 0, 0, "ownerA", "outsider");
  // They look after salaries, but only the owner sees their own pay.
  await setPay(7000, 0, 0, 0, "outsider", "teacherA1");
  expect(await run("outsider", "select name from staff_pay")).toEqual([{ name: "teacherA1" }]);
  await run("outsider", "select prepare_salaries($1, '2026-10-01')", [p.instituteA]);
  expect(await own("select name from salaries")).toEqual([{ name: "teacherA1" }]);
  await prepare("2026-10-01");
  expect(await own("select name, branch_id from salaries where owner_only")).toEqual([{ name: "outsider", branch_id: p.branchA1 }]);
});
