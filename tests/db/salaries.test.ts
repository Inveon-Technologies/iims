/** Tries to misuse salaries: other people's pay, wrong splits, changed slips and double payments. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let member: Record<string, string>;

const call = (person: string | null, query: string, values: unknown[] = [], keep = false) =>
  people.as(person, async (db) => (await db.query(query, values)).rows, keep);
const setPay = (person: string, who: string, rupees: number, shares: [string, number][], keep = false) =>
  call(person, "select set_staff_pay($1, $2, 0, 0, 0, $3)", [
    member[who], rupees * 100, JSON.stringify(shares.map(([branch_id, percent]) => ({ branch_id, percent }))),
  ], keep);
const prepare = async (person: string, keep = false, month = "2026-11-01") =>
  (await call(person, "select prepare_salaries($1, $2) as made", [people.instituteA, month], keep))[0].made;
const find = async (name: string, status = "draft") =>
  (await people.owner.query("select * from salaries where name = $1 and status = $2", [name, status])).rows[0];
const pay = (person: string, id: string, net: unknown, keep = false, day = "2026-12-01") =>
  call(person, "select pay_salary($1, $2, $2, $3, 'upi', 'UTR1')", [id, net, day], keep);

beforeAll(async () => {
  people = await createPeople();
  const { rows } = await people.owner.query("select id, user_id from memberships");
  member = Object.fromEntries(rows.map((row) => [row.user_id, row.id]));
}, 60_000);
afterAll(() => people?.close());

test("only the owner, or for a teacher the admin of the branch, sets the pay", async () => {
  const { branchA1, branchA2, branchB1 } = people;
  for (const person of ["teacherA1", "adminA2", "studentA1", "ownerB", "outsider"]) {
    await expect(setPay(person, "teacherA1", 1, [[branchA1, 100]]), person).rejects.toThrow(/privilege/);
  }
  // A branch admin sets neither their own pay nor that of another admin, and nobody pays a student.
  await expect(setPay("adminA1", "adminA1", 1, [[branchA1, 100]])).rejects.toThrow(/privilege/);
  await expect(setPay("ownerA", "studentA1", 1, [[branchA1, 100]])).rejects.toThrow(/privilege/);
  await expect(setPay("adminA1", "teacherA1", 1, [[branchA1, 50], [branchA2, 50]])).rejects.toThrow("owner_shares");
  for (const shares of [[[branchA1, 99]], [[branchA1, 50], [branchA1, 50]], [[branchA1, 60], [branchB1, 40]], [[branchA1, 110], [branchA2, -10]], []]) {
    await expect(setPay("ownerA", "teacherA1", 1, shares as [string, number][])).rejects.toThrow("shares_wrong");
  }
  await setPay("adminA1", "teacherA1", 30000, [[branchA1, 100]], true);
  await setPay("ownerA", "teacherA1", 30001, [[branchA1, 66.67], [branchA2, 33.33]], true);
  // The branch admin cannot undo what the owner arranged.
  await expect(setPay("adminA1", "teacherA1", 30000, [[branchA1, 100]])).rejects.toThrow("owner_shares");
  await setPay("ownerA", "adminA1", 50000, [[branchA1, 100]], true);
  await expect(call("adminA1", "update staff_pay set monthly_paise = 1")).rejects.toThrow(/permission denied/);
});

test("a branch admin prepares the teachers' salaries, and preparing twice changes nothing", async () => {
  expect(await prepare("adminA2")).toBe(0);
  expect(await prepare("teacherA1")).toBe(0);
  expect(await prepare("adminA1", true)).toBe(1);
  expect(await prepare("ownerA", true)).toBe(1);
  expect(await prepare("ownerA", true)).toBe(0);
  await expect(prepare("ownerA", false, "2999-01-01")).rejects.toThrow("month_in_future");
});

test("the split adds up to the paisa, also after money is added or taken away", async () => {
  const { id } = await find("teacherA1");
  const change = (person: string, lines: unknown, keep = false) => call(person, "select change_salary($1, $2)", [id, JSON.stringify(lines)], keep);
  for (const person of ["teacherA1", "adminA2", "ownerB"]) await expect(change(person, [])).rejects.toThrow(/privilege/);
  await expect(change("adminA1", [{ label: "Leave", amount: -3000101 }])).rejects.toThrow("less_than_zero");
  await expect(change("adminA1", [{ label: "", amount: 5 }])).rejects.toThrow("lines_wrong");
  await expect(change("adminA1", [{ label: "Nothing" }])).rejects.toThrow("lines_wrong");
  await change("adminA1", [{ label: "Extra classes", amount: 200000 }, { label: "Leave", amount: -99999 }], true);
  const salary = await find("teacherA1");
  expect(Number(salary.net_paise)).toBe(3100101);
  expect(salary.shares.map((share: { amount: number }) => share.amount)).toEqual([3100101 - 1033263, 1033263]);
});

test("a salary is paid once, gets a number, and is then only cancelled", async () => {
  const { id, net_paise: net } = await find("teacherA1");
  expect(await people.count("teacherA1", "select 1 from salaries")).toBe(0);
  await expect(pay("adminA2", id, net)).rejects.toThrow(/privilege/);
  await expect(pay("adminA1", id, 1)).rejects.toThrow("salary_changed");
  await expect(pay("adminA1", id, net, false, "2999-01-01")).rejects.toThrow("paid_in_future");
  await pay("adminA1", id, net, true);
  await expect(pay("adminA1", id, net)).rejects.toThrow("salary_changed");
  await expect(call("ownerA", "select change_salary($1, '[]')", [id])).rejects.toThrow("salary_changed");
  await expect(call("ownerA", "select remove_draft_salary($1)", [id])).rejects.toThrow("salary_changed");
  const paid = await find("teacherA1", "paid");
  expect(paid.slip_no).toBe("A1-S0001");
  expect(paid.paid_by_name).toBe("adminA1");
  // The month is taken until the slip is cancelled.
  expect(await prepare("adminA1")).toBe(0);
  await expect(call("adminA1", "select cancel_salary($1, null)", [id]).then(() => find("teacherA1", "cancelled"))).resolves.toBeUndefined();
  await call("adminA1", "select cancel_salary($1, 'Wrong amount')", [id], true);
  expect(await prepare("adminA1", true)).toBe(1);
  const again = await find("teacherA1");
  await pay("adminA1", again.id, again.net_paise, true);
  expect((await find("teacherA1", "paid")).slip_no).toBe("A1-S0002");
});

test("people see their own slips, and admins never see what other admins earn", async () => {
  const names = async (person: string | null, table = "salaries") =>
    [...new Set((await call(person, `select name from ${table} order by name`)).map((row) => row.name))];
  const draft = await find("adminA1");
  await expect(pay("adminA1", draft.id, draft.net_paise)).rejects.toThrow(/privilege/);
  expect(await names("adminA1")).toEqual(["teacherA1"]);
  await pay("ownerA", draft.id, draft.net_paise, true);
  expect(await names("ownerA")).toEqual(["adminA1", "teacherA1"]);
  expect(await names("adminA1")).toEqual(["adminA1", "teacherA1"]);
  expect(await names("adminA1", "staff_pay")).toEqual(["teacherA1"]);
  expect(await names("teacherA1")).toEqual(["teacherA1"]);
  expect(await names("teacherA1", "staff_pay")).toEqual([]);
  for (const person of ["studentA1", "ownerB", "outsider", null, "adminA2"]) expect(await names(person), String(person)).toEqual([]);

  // The other branch sees its own part and nothing more.
  const costs = await call("adminA2", "select branch, percent::float, amount_paise::int as amount from salary_costs");
  expect(costs).toEqual([{ branch: "Branch A2", percent: 33.33, amount: 999933 }]);
  expect(await people.count("adminA1", "select 1 from salary_costs where name = 'adminA1'")).toBe(0);
  const seen = await call("adminA1", "select subject from audit_entries where entity_type in ('salary', 'staff_pay')");
  expect(new Set(seen.map((row) => row.subject))).toEqual(new Set(["teacherA1"]));
  expect(await people.count("ownerA", "select 1 from audit_entries where entity_type = 'salary' and subject = 'adminA1'")).toBe(1);
});
