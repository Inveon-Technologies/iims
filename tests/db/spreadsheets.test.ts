import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { runAsUser, type Transaction } from "@/db/as-user";
import { admissions } from "@/db/schema";
import { loadBranchFigures } from "@/lib/dashboard";
import { loadSheet, sheets, type SheetId } from "@/lib/exports";
import { countWaiting } from "@/lib/waiting-students";
import { createPeople } from "./people";

let p: Awaited<ReturnType<typeof createPeople>>;
let pool: Pool;
let course: string;
const scope = { branchId: null, month: "2026-03-01", date: "2026-03-20", timezone: "Asia/Kolkata" };
const as = <T>(userId: string, work: (tx: Transaction) => Promise<T>) => runAsUser(drizzle(pool), userId, work);

beforeAll(async () => {
  p = await createPeople();
  pool = new Pool({ connectionString: p.urls.app });
  course = (await p.owner.query("insert into courses (institute_id, name) values ($1, 'Python') returning id", [p.instituteA])).rows[0].id;
  // Many admissions in one statement still get one number each, in order.
  const people = (branchId: string, names: string[]) =>
    names.map((name) => ({
      instituteId: p.instituteA, branchId, courseId: course, name, phone: "+91 98765-43210", email: `${name}@example.com`,
      admittedOn: "2026-03-05",
    }));
  const saved = await as("ownerA", (tx) =>
    tx.insert(admissions).values(people(p.branchA1, ["asha", "ben", "cara"])).returning({ id: admissions.id, no: admissions.admissionNo }));
  expect(saved.map((row) => row.no)).toEqual(["A1-0001", "A1-0002", "A1-0003"]);
  await as("ownerA", (tx) => tx.insert(admissions).values(people(p.branchA2, ["dev"])));
  await p.as("adminA1", async (db) => {
    await db.query(
      `insert into fee_plans (institute_id, branch_id, admission_id, total_paise, instalments)
       values ($1, $2, $3, 100000, '[{"due_on":"2026-03-10","amount":60000},{"due_on":"2026-04-10","amount":40000}]')`,
      [p.instituteA, p.branchA1, saved[0].id]);
    for (const [amount, day] of [[10000, "2026-02-20"], [25000, "2026-03-08"], [5000, "2026-03-09"]]) {
      await db.query(
        "insert into payments (institute_id, branch_id, admission_id, amount_paise, method, paid_on) values ($1, $2, $3, $4, 'upi', $5)",
        [p.instituteA, p.branchA1, saved[0].id, amount, day]);
    }
    await db.query("update payments set cancel_reason = 'Typed twice' where amount_paise = 5000");
  }, true);
  await p.owner.query(
    `insert into enquiries (institute_id, branch_id, name, phone, source, created_at) values
       ($1, $2, 'Late on the 28th', '9876543210', 'phone', '2026-02-28T19:00:00Z'), ($1, $2, 'February', '9876543211', 'phone', '2026-02-28T18:00:00Z')`,
    [p.instituteA, p.branchA1]);
}, 30_000);
afterAll(async () => {
  await pool.end();
  await p.close();
});

test("each branch's month is counted in the institute's own time zone", async () => {
  const rows = await as("ownerA", (tx) => loadBranchFigures(tx, p.instituteA, "2026-03-20"));
  expect(rows).toEqual([
    expect.objectContaining({ name: "Branch A1", students: 4, enquiries: 1, admissions: 3, collected: 25000, collectedBefore: 10000, overdue: 25000 }),
    expect.objectContaining({ name: "Branch A2", students: 2, enquiries: 0, admissions: 1, collected: 0, overdue: 0 }),
  ]);
  const names = async (who: string) => (await as(who, (tx) => loadBranchFigures(tx, p.instituteA, "2026-03-20"))).map((row) => row.name);
  expect(await names("adminA2")).toEqual(["Branch A2"]);
  for (const who of ["teacherA1", "studentA1", "ownerB"]) expect(await names(who), who).toEqual([]);
});

test("sheets hold the right rows, and only of branches the person manages", async () => {
  const sheet = (who: string, id: SheetId, branchId: string | null = null) =>
    as(who, (tx) => loadSheet(tx, id, { ...scope, branchId, instituteId: p.instituteA }));
  const students = await sheet("ownerA", "students");
  expect(students).toHaveLength(5);
  expect(students[1]).toEqual([
    "A1-0001", "asha", "919876543210", "asha@example.com", null, null, null, null, "Python", "Branch A1", "2026-03-05", "No", 1000, 350, 650,
  ]);
  expect((await sheet("ownerA", "due")).slice(1).map((row) => [row[0], row[1], row.at(-1)])).toEqual([
    ["2026-03-10", 10, 250], ["2026-04-10", 0, 400],
  ]);
  const receipts = (await sheet("ownerA", "receipts")).slice(1);
  expect(receipts.map((row) => row.slice(8, 11))).toEqual([[250, null, null], [0, 50, "Typed twice"]]);
  expect((await sheet("ownerA", "enquiries")).slice(1).map((row) => row.slice(0, 2))).toEqual([["2026-03-01", "Late on the 28th"]]);

  expect(await sheet("adminA2", "students")).toHaveLength(2);
  expect(await sheet("adminA2", "students", p.branchA1)).toHaveLength(1);
  for (const id of Object.keys(sheets) as SheetId[]) {
    for (const who of ["teacherA1", "studentA1", "ownerB"]) expect(await sheet(who, id), `${who} ${id}`).toHaveLength(1);
  }
});

test("a download is written in the activity record, and only managers can make one", async () => {
  const record = (who: string) => p.as(who, (db) => db.query("select record_export($1, 'Students')", [p.instituteA]), true);
  await record("adminA1");
  const { rows } = await p.owner.query("select actor_user_id, subject from audit_log where entity_type = 'export'");
  expect(rows).toEqual([{ actor_user_id: "adminA1", subject: "Students" }]);
  for (const who of ["teacherA1", "studentA1", "ownerB"]) await expect(record(who), who).rejects.toThrow();
});

test("students without an invitation are counted, and only their own branch can invite them", async () => {
  expect(await as("ownerA", (tx) => countWaiting(tx, p.instituteA))).toBe(4);
  expect(await as("adminA2", (tx) => countWaiting(tx, p.instituteA))).toBe(1);
  await p.as("adminA1", (db) => p.invite(db, "adminA1", "asha", "student", p.instituteA, p.branchA1, "secret-asha"), true);
  expect(await as("ownerA", (tx) => countWaiting(tx, p.instituteA))).toBe(3);

  const { rows } = await p.owner.query("select id from admissions where name = 'ben'");
  const queue = (who: string) => p.as(who, (db) => db.query("select queue_invitation($1, 'sealed', 'Admin')", [rows[0].id]), true);
  for (const who of ["adminA2", "teacherA1", "studentA1", "ownerB"]) await expect(queue(who), who).rejects.toThrow();
  await queue("adminA1");
  const { rows: waiting } = await p.owner.query("select kind, recipient, details from messages");
  expect(waiting).toEqual([{ kind: "invitation", recipient: "ben@example.com", details: { sealed: "sealed", branch: "Branch A1", sender: "Admin" } }]);
});
