/** A team member can do the work they were given in their branches, and nothing else. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addClasses, createPeople, hash } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let classes: Awaited<ReturnType<typeof addClasses>>;
let course: string;

const insert = (person: string, table: string, row: Record<string, unknown>, keep = false) =>
  people.as(person, async (db) => {
    const full: Record<string, unknown> = { id: randomUUID(), institute_id: people.instituteA, ...row };
    const names = Object.keys(full);
    await db.query(`insert into ${table} (${names}) values (${names.map((_, index) => `$${index + 1}`)})`, Object.values(full));
    return full.id as string;
  }, keep);

const inviteTeam = (from: string, to: string, branch: string | null, areas: string[], token: string, keep = true) =>
  people.as(from, (db) =>
    db.query(
      `insert into invitations (institute_id, branch_id, email, role, areas, token_hash, invited_by, expires_at)
       values ($1, $2, $3, 'team', $4, $5, $6, now() + interval '7 days')`,
      [people.instituteA, branch, `${to}@example.com`.toLowerCase(), areas, hash(token), from],
    ), keep);

async function addTeam(from: string, name: string, branch: string | null, areas: string[]) {
  await people.addUser(name);
  await inviteTeam(from, name, branch, areas, name);
  await people.accept(name, name);
}
const student = (branch: string, name: string) => ({ branch_id: branch, course_id: course, name, phone: "9876543210", admitted_on: "2026-01-01" });
const seen = (person: string, table: string) => people.count(person, `select 1 from ${table}`);

beforeAll(async () => {
  people = await createPeople();
  classes = await addClasses(people);
  course = (await people.owner.query("select id from courses limit 1")).rows[0].id;
  await addTeam("adminA1", "desk", people.branchA1, ["enquiries", "admissions"]);
  await addTeam("adminA1", "cashier", people.branchA1, ["fees"]);
  await addTeam("ownerA", "head", null, ["teaching"]);
  await addTeam("ownerA", "payroll", people.branchA1, ["salaries"]);
  for (const branch of [people.branchA1, people.branchA2]) {
    await insert("ownerA", "enquiries", { branch_id: branch, name: "Asha", phone: "9876543210", source: "phone" }, true);
    const admission = await insert("ownerA", "admissions", student(branch, "Ravi"), true);
    await insert("ownerA", "fee_plans", {
      branch_id: branch, admission_id: admission, total_paise: 100000, discount_paise: 0,
      instalments: JSON.stringify([{ due_on: "2026-01-01", amount: 100000 }]),
    }, true);
  }
}, 60_000);
afterAll(() => people?.close());

test("only the owner invites for the whole institute, and an admin only for their branch", async () => {
  await expect(inviteTeam("adminA1", "x", null, ["fees"], "t1", false)).rejects.toThrow(/row-level security/);
  await expect(inviteTeam("adminA1", "x", people.branchA2, ["fees"], "t2", false)).rejects.toThrow(/row-level security/);
  await expect(inviteTeam("desk", "x", people.branchA1, ["fees"], "t3", false)).rejects.toThrow(/row-level security/);
  await expect(inviteTeam("ownerA", "x", null, [], "t4", false)).rejects.toThrow(/invitations_areas_check/);
  await inviteTeam("ownerA", "x", null, ["fees"], "t5", false);
});

test("someone at the front desk works with enquiries and admissions of their branch", async () => {
  expect(await seen("desk", "enquiries")).toBe(1);
  expect(await seen("desk", "admissions")).toBe(1);
  await insert("desk", "enquiries", { branch_id: people.branchA1, name: "New", phone: "9876543219", source: "walk_in" });
  await insert("desk", "admissions", student(people.branchA1, "New"));
  await expect(insert("desk", "admissions", student(people.branchA2, "New"))).rejects.toThrow(/row-level security/);
  for (const table of ["fee_plans", "payments", "staff_pay", "salaries", "questions", "audit_log", "staff_punches", "class_sessions"]) {
    expect(await seen("desk", table), table).toBe(0);
  }
  // The students of the branch, and themselves.
  const { rows } = await people.as("desk", (db) => db.query("select distinct role from member_directory order by role"));
  expect(rows.map((row) => row.role)).toEqual(["student", "team"]);
  await people.as("desk", (db) => people.invite(db, "desk", "someone", "student", people.instituteA, people.branchA1, "s1"));
  await expect(
    people.as("desk", (db) => people.invite(db, "desk", "someone", "teacher", people.instituteA, people.branchA1, "s2")),
  ).rejects.toThrow(/row-level security/);
});

test("a cashier takes payments and cannot change who is admitted", async () => {
  const { rows: [{ id }] } = await people.owner.query("select id from admissions where branch_id = $1", [people.branchA1]);
  await insert("cashier", "payments", { branch_id: people.branchA1, admission_id: id, amount_paise: 5000, method: "cash", paid_on: "2026-01-01" });
  expect(await seen("cashier", "fee_plans")).toBe(1);
  expect(await people.count("cashier", "update admissions set name = 'Other'")).toBe(0);
  await expect(insert("cashier", "admissions", student(people.branchA1, "New"))).rejects.toThrow(/row-level security/);
  expect(await seen("cashier", "enquiries")).toBe(0);
  expect(await seen("desk", "payments")).toBe(0);
});

test("a head of teaching sees every batch of the institute, but no money", async () => {
  expect(await seen("head", "branches")).toBe(2);
  expect(await seen("head", "batches")).toBe(2);
  expect(await people.count("head", `update batches set room = '4' where id = '${classes.batch}'`)).toBe(1);
  await insert("head", "class_sessions", { branch_id: people.branchA1, batch_id: classes.batch });
  for (const table of ["admissions", "fee_plans", "payments", "staff_pay", "enquiries", "audit_log"]) {
    expect(await seen("head", table), table).toBe(0);
  }
  expect(await seen("cashier", "class_sessions")).toBe(0);
});

test("whoever does salaries pays teachers, but not themselves or an admin", async () => {
  const id = async (user: string) => (await people.owner.query("select id from memberships where user_id = $1", [user])).rows[0].id;
  const share = JSON.stringify([{ branch_id: people.branchA1, percent: 100 }]);
  const pay = async (person: string, whom: string) => {
    const member = await id(whom);
    return people.as(person, (db) => db.query("select set_staff_pay($1, 100000, 0, 0, 0, $2)", [member, share]));
  };
  await pay("payroll", "teacherA1");
  for (const whom of ["payroll", "adminA1", "studentA1"]) await expect(pay("payroll", whom)).rejects.toThrow();
  await expect(pay("cashier", "teacherA1")).rejects.toThrow();
});

test("nobody gives themselves more to do, and stopping access ends it all", async () => {
  expect(await people.count("desk", "update memberships set areas = '{fees}'")).toBe(0);
  expect(await people.count("adminA2", "update memberships set areas = '{fees}' where user_id = 'desk'")).toBe(0);
  const set = (areas: string, user: string) =>
    people.as("ownerA", (db) => db.query(`update memberships set areas = '${areas}' where user_id = '${user}'`));
  await expect(set("{}", "desk")).rejects.toThrow(/memberships_areas_check/);
  await expect(set("{fees}", "studentA1")).rejects.toThrow(/memberships_areas_check/);
  // A teacher can get more to do beside their own classes.
  expect(await seen("teacherA1", "enquiries")).toBe(0);
  await people.as("adminA1", (db) => db.query("update memberships set areas = '{enquiries}' where user_id = 'teacherA1'"), true);
  expect(await seen("teacherA1", "enquiries")).toBe(1);
  await people.as("adminA1", (db) => db.query("update memberships set status = 'suspended' where user_id = 'cashier'"), true);
  expect(await seen("cashier", "payments")).toBe(0);
  expect(await seen("cashier", "fee_plans")).toBe(0);
});
