/** Tries to misuse fees and receipts: other people's money, wrong sums, and changed receipts. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let course: string, admission: string, otherAdmission: string, unset: string;

const insert = (person: string, table: string, row: Record<string, unknown>, keep = false) =>
  people.as(
    person,
    async (db) => {
      const full: Record<string, unknown> = { id: randomUUID(), ...row };
      const names = Object.keys(full);
      await db.query(
        `insert into ${table} (${names}) values (${names.map((_, index) => `$${index + 1}`)})`,
        Object.values(full),
      );
      return full.id as string;
    },
    keep,
  );
const inA1 = () => ({ institute_id: people.instituteA, branch_id: people.branchA1 });
const plan = (admissionId: string, values = {}) => ({
  ...inA1(), admission_id: admissionId, total_paise: 1000, discount_paise: 100, discount_reason: "Sibling",
  instalments: JSON.stringify([{ due_on: "2026-01-31", amount: 500 }, { due_on: "2026-02-28", amount: 400 }]), ...values,
});
const payment = (values = {}) => ({
  ...inA1(), admission_id: admission, amount_paise: 100, method: "cash", paid_on: "2026-01-05",
  number: 99, receipt_no: "FAKE", student_name: "x", course_name: "x", balance_paise: 0, received_by: "ownerA", received_by_name: "x",
  ...values,
});
const admit = (name: string, membership: string | null = null) =>
  insert("adminA1", "admissions", {
    ...inA1(), course_id: course, name, phone: "9876543210", admitted_on: "2026-01-01", number: 0, admission_no: "", membership_id: membership,
  }, true);
const cancel = (person: string, id: string, keep = false) =>
  people.as(person, async (db) => (await db.query("update payments set cancel_reason = 'Typed wrong' where id = $1", [id])).rowCount, keep);

beforeAll(async () => {
  people = await createPeople();
  course = await insert("ownerA", "courses", { institute_id: people.instituteA, name: "Python" }, true);
  const { rows } = await people.owner.query("select id from memberships where user_id = 'studentA1'");
  admission = await admit("Student A1", rows[0].id);
  otherAdmission = await admit("Someone Else");
  unset = await admit("No Fees");
  await insert("adminA1", "fee_plans", plan(admission), true);
  await insert("adminA1", "fee_plans", plan(otherAdmission), true);
  await insert("adminA1", "payments", payment({ amount_paise: 600 }), true);
  await insert("adminA1", "payments", payment({ admission_id: otherAdmission }), true);
}, 60_000);

afterAll(() => people?.close());

test.each(["fee_plans", "payments", "fee_instalments"])("%s is seen only by managers and its own student", async (table) => {
  const query = `select distinct admission_id from ${table}`;
  for (const person of ["ownerA", "adminA1"]) expect(await people.count(person, query)).toBe(2);
  const own = await people.as("studentA1", async (db) => (await db.query(query)).rows);
  expect(own).toEqual([{ admission_id: admission }]);
  for (const person of [null, "outsider", "adminA2", "teacherA1", "studentA2", "ownerB"]) {
    expect(await people.count(person, query), String(person)).toBe(0);
  }
});

test("a student without a batch sees the course they are admitted to, and no other", async () => {
  await insert("ownerA", "courses", { institute_id: people.instituteA, name: "Design" }, true);
  const names = await people.as("studentA1", async (db) => (await db.query("select name from courses")).rows);
  expect(names).toEqual([{ name: "Python" }]);
  expect(await people.count("studentA2", "select name from courses")).toBe(0);
});

test("only managers of the branch can set fees, take payments or cancel receipts", async () => {
  const id = await insert("adminA1", "payments", payment(), true);
  for (const person of ["adminA2", "teacherA1", "studentA1", "ownerB"]) {
    await expect(insert(person, "fee_plans", plan(unset)), person).rejects.toThrow(/row-level security/);
    await expect(insert(person, "payments", payment()), person).rejects.toThrow(/row-level security/);
    expect(await cancel(person, id), person).toBe(0);
    expect(await people.count(person, "update fee_plans set total_paise = total_paise"), person).toBe(0);
  }
  await expect(insert("ownerA", "payments", payment({ branch_id: people.branchA2 }))).rejects.toThrow(/foreign key/);
  await cancel("adminA1", id, true);
});

test("the database writes the receipt, whatever the app sends", async () => {
  const { rows } = await people.owner.query("select * from payments where admission_id = $1 order by number limit 1", [admission]);
  expect(rows[0]).toMatchObject({
    number: 1, receipt_no: "A1-R0001", student_name: "Student A1", course_name: "Python",
    balance_paise: "300", received_by: "adminA1", received_by_name: "adminA1", cancelled_at: null,
  });
});

test("payments fill the oldest instalment first", async () => {
  const rows = await people.as("studentA1", async (db) =>
    (await db.query("select amount_paise::int as amount, paid_paise::int as paid from fee_instalments order by position")).rows,
  );
  expect(rows).toEqual([{ amount: 500, paid: 500 }, { amount: 400, paid: 100 }]);
});

test("a receipt can be cancelled once, never changed or deleted, and frees the balance", async () => {
  await expect(people.count("ownerA", "update payments set amount_paise = 1")).rejects.toThrow(/permission denied/);
  await expect(people.count("ownerA", "delete from payments")).rejects.toThrow(/permission denied/);
  await expect(people.count("ownerA", "delete from fee_plans")).rejects.toThrow(/permission denied/);
  await expect(insert("adminA1", "payments", payment({ amount_paise: 301 }))).rejects.toThrow(/more_than_due/);
  const id = await insert("adminA1", "payments", payment({ amount_paise: 300 }), true);
  await expect(insert("adminA1", "payments", payment({ amount_paise: 1 }))).rejects.toThrow(/more_than_due/);
  expect(await cancel("ownerA", id, true)).toBe(1);
  await expect(cancel("ownerA", id)).rejects.toThrow(/already_cancelled/);
  const { rows } = await people.owner.query("select cancelled_by, cancelled_at from payments where id = $1", [id]);
  expect(rows[0]).toMatchObject({ cancelled_by: "ownerA", cancelled_at: expect.any(Date) });
  await insert("adminA1", "payments", payment({ amount_paise: 300 }));
});

test("payments need fees, a real amount and a day that is not in the future", async () => {
  await expect(insert("adminA1", "payments", payment({ admission_id: unset }))).rejects.toThrow(/fees_not_set/);
  await expect(insert("adminA1", "payments", payment({ amount_paise: 0 }))).rejects.toThrow(/check constraint/);
  await expect(insert("adminA1", "payments", payment({ paid_on: "2100-01-01" }))).rejects.toThrow(/paid_in_future/);
});

test("two payments at the same moment cannot take more than is owed", async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () => insert("adminA1", "payments", payment({ admission_id: otherAdmission, amount_paise: 300 }), true)),
  );
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
  const { rows } = await people.owner.query("select count(distinct number) = max(number) as unbroken from payments");
  expect(rows[0].unbroken).toBe(true);
});

test("instalments must be in order and add up, and fees cannot drop below what is paid", async () => {
  const list = (...items: [string, unknown][]) => JSON.stringify(items.map(([due_on, amount]) => ({ due_on, amount })));
  for (const instalments of [
    list(["2026-01-01", 899]), list(["2026-02-01", 400], ["2026-01-01", 500]), list(["2026-01-01", 1000], ["2026-02-01", -100]),
    list(["2026-01-01", 450], ["2026-01-01", 450]), list(["soon", 900]), "[]", "{}", "[900]",
  ]) {
    await expect(insert("adminA1", "fee_plans", plan(unset, { instalments })), instalments).rejects.toThrow(/fee_plans_instalments_check/);
  }
  await expect(insert("adminA1", "fee_plans", plan(unset, { discount_reason: null }))).rejects.toThrow(/check constraint/);
  await insert("adminA1", "fee_plans", plan(unset, { discount_paise: 1000, instalments: "[]" }));
  await expect(
    people.count("adminA1", `update fee_plans set total_paise = 500, instalments = '${list(["2026-01-01", 400])}' where admission_id = $1`, [admission]),
  ).rejects.toThrow(/less_than_paid/);
});

test("every fee change is in the activity record", async () => {
  const { rows } = await people.owner.query(
    "select entity_type, action, count(*)::int as total from audit_log where entity_type in ('fee_plan', 'payment') and subject = 'Student A1' group by 1, 2 order by 1, 2",
  );
  expect(rows).toEqual([
    { entity_type: "fee_plan", action: "created", total: 1 },
    { entity_type: "payment", action: "created", total: 3 },
    { entity_type: "payment", action: "updated", total: 2 },
  ]);
});
