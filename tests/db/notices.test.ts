/** Notices, holidays, notes as text and files, copies of a course, and the limits of a plan. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { addClasses, createPeople } from "./people";

type Row = Record<string, unknown>;
let p: Awaited<ReturnType<typeof createPeople>>;
let c: Awaited<ReturnType<typeof addClasses>>;

const run = <T extends object = Row>(who: string | null, query: string, values: unknown[] = []) =>
  p.as(who, async (db) => (await db.query<T>(query, values)).rows, true);
const own = async (query: string, values: unknown[] = []) => (await p.owner.query<Row>(query, values)).rows;
const write = (who: string, to: { branch?: string; batch?: string; audience?: string; email?: boolean } = {}, title = "Hello") =>
  run(
    who,
    `insert into notices (institute_id, branch_id, batch_id, audience, title, body, by_email, created_by, created_by_name)
     values ($1, $2, $3, $4, $5, 'Some text', $6, 'someone', 'Someone else')`,
    [p.instituteA, to.branch ?? null, to.batch ?? null, to.audience ?? "everyone", title, to.email ?? false],
  );
const titles = async (who: string) => (await run<{ title: string }>(who, "select title from notices order by title")).map(({ title }) => title);
const unread = async (who: string) => (await run(who, "select unread_notices($1) as total", [p.instituteA]))[0].total;
const jpeg = (size = 200) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size)]);
const addFile = (who: string, batch = c.batch, content = jpeg()) =>
  run<{ id: string }>(who, "select add_note_file($1, null, 'Scan', 'scan.jpg', 'jpeg', $2) as id", [batch, content]);

beforeAll(async () => {
  p = await createPeople();
  c = await addClasses(p);
}, 60_000);
afterAll(() => p?.close());

test("a notice reaches the people it is for and nobody else", async () => {
  await write("ownerA", {}, "1 all");
  await write("adminA1", { branch: p.branchA1, audience: "students" }, "2 students");
  await write("adminA1", { branch: p.branchA1, audience: "staff" }, "3 staff");
  await write("teacherA1", { branch: p.branchA1, batch: c.batch }, "4 batch");
  expect(await titles("studentA1")).toEqual(["1 all", "2 students", "4 batch"]);
  expect(await titles("studentA1c")).toEqual(["1 all", "2 students"]);
  expect(await titles("studentA2")).toEqual(["1 all"]);
  expect(await titles("teacherA1b")).toEqual(["1 all", "3 staff"]);
  expect(await titles("teacherA1")).toEqual(["1 all", "3 staff", "4 batch"]);
  for (const who of ["ownerB", "outsider"]) expect(await titles(who)).toEqual([]);
  // The name comes from the sign-in and not from the form.
  expect(await own("select distinct created_by, created_by_name from notices where title = '4 batch'")).toEqual([{ created_by: "teacherA1", created_by_name: "teacherA1" }]);
});

test("only those in charge of a place can write to it or take a notice away", async () => {
  for (const [who, to] of [
    ["adminA1", {}], ["adminA1", { branch: p.branchA2 }], ["teacherA1", { branch: p.branchA1 }], ["teacherA1", { branch: p.branchA1, batch: c.otherBatch }],
    ["studentA1", { branch: p.branchA1, batch: c.batch }], ["ownerB", {}],
  ] as const) await expect(write(who, to), who).rejects.toThrow(/row-level security/);
  await run("studentA1", "update notices set is_active = false");
  await run("teacherA1", "update notices set is_active = false where title = '1 all'");
  expect(await titles("studentA1")).toHaveLength(3);
  await run("teacherA1", "update notices set is_active = false where title = '4 batch'");
  expect(await titles("studentA1")).toEqual(["1 all", "2 students"]);
});

test("notices are counted until they are read", async () => {
  expect(await unread("studentA1")).toBe(2);
  expect(await unread("ownerB")).toBe(0);
  await run("studentA1", "select read_notices($1)", [p.instituteA]);
  expect(await unread("studentA1")).toBe(0);
  await write("ownerA", {}, "5 later");
  expect([await unread("studentA1"), await unread("ownerA")]).toEqual([1, 2]);
});

test("an email goes once to each student who is in the place", async () => {
  await own(
    `insert into admissions (institute_id, branch_id, course_id, membership_id, name, phone, email, admitted_on)
     select $1, $2, course_id, $3::uuid, 'Asha', '9876543210', 'asha@example.com', '2027-01-04' from batches where id in ($4, $5)`,
    [p.instituteA, p.branchA1, c.member.studentA1, c.batch, c.otherBatch],
  );
  await write("teacherA1", { branch: p.branchA1, batch: c.batch, email: true }, "6 mail");
  await write("teacherA1b", { branch: p.branchA1, batch: c.otherBatch, email: true }, "7 other");
  await write("adminA1", { branch: p.branchA1, audience: "staff", email: true }, "8 staff");
  expect(await own("select kind, recipient, details ->> 'title' as title from messages where kind = 'notice'")).toEqual([{ kind: "notice", recipient: "asha@example.com", title: "6 mail" }]);
});

test("branch admins keep the holidays of their branch, and everyone sees them", async () => {
  const add = (who: string, branch: string | null) =>
    run(who, "insert into holidays (institute_id, branch_id, name, from_on, to_on) values ($1, $2, 'Diwali', '2027-10-28', '2027-10-30')", [p.instituteA, branch]);
  await add("ownerA", null);
  await add("adminA1", p.branchA1);
  for (const [who, branch] of [["adminA1", null], ["adminA1", p.branchA2], ["teacherA1", p.branchA1], ["studentA1", p.branchA1]] as const) {
    await expect(add(who, branch), who).rejects.toThrow(/row-level security/);
  }
  expect(await p.count("studentA2", "select * from holidays")).toBe(2);
  expect(await p.count("ownerB", "select * from holidays")).toBe(0);
  await run("adminA1", "delete from holidays");
  expect(await own("select branch_id from holidays")).toEqual([{ branch_id: null }]);
});

test("a note is a link, a text or a file, and only its batch can open the file", async () => {
  const add = (columns: string, values: string) =>
    run("teacherA1", `insert into batch_notes (institute_id, branch_id, batch_id, title, ${columns}) values ($1, $2, $3, 'Written', ${values})`, [p.instituteA, p.branchA1, c.batch]);
  await add("body", "'Area is $x^2$'");
  await expect(add("body, url", "'Text', 'https://example.com'")).rejects.toThrow(/batch_notes_one_kind/);
  await addFile("teacherA1");
  for (const who of ["studentA1", "teacherA1b", "outsider"]) await expect(addFile(who), who).rejects.toThrow(/permission|privilege/);
  await expect(addFile("teacherA1", c.batch, Buffer.alloc(200))).rejects.toThrow(/note_files/);
  const files = (who: string) => p.count(who, "select * from note_files");
  expect([await files("studentA1"), await files("studentA1c"), await files("ownerB")]).toEqual([1, 0, 0]);
  await expect(run("teacherA1", "delete from note_files")).rejects.toThrow(/permission denied/);
});

test("notes are copied once between batches of the same teacher", async () => {
  const copy = (who: string) => run(who, "select copy_notes($1, $2) as total", [c.batch, c.otherBatch]);
  await expect(copy("teacherA1")).rejects.toThrow(/privilege/);
  expect((await copy("adminA1"))[0].total).toBe(2);
  expect((await copy("adminA1"))[0].total).toBe(0);
  expect(await p.count("studentA1c", "select * from note_files")).toBe(1);
  await run("teacherA1", "update batch_notes set is_active = false where title = 'Scan' and batch_id = $1", [c.batch]);
  expect(await p.count("studentA1", "select * from note_files")).toBe(0);
});

test("a course is copied with shared subjects or with its own", async () => {
  const [{ course_id }] = await own("select course_id from batches where id = $1", [c.batch]);
  const copy = (who: string, name: string, separate: boolean) => run(who, "select copy_course($1, $2, $3) as id", [course_id, name, separate]);
  await expect(copy("adminA1", "Mine", false)).rejects.toThrow(/privilege/);
  const subjects = async (id: unknown) => own(
    `select s.name, s.id = $2 as same, (select count(*)::int from topics t where t.subject_id = s.id) as topics
     from course_subjects cs join subjects s on s.id = cs.subject_id where cs.course_id = $1`, [id, c.subject],
  );
  expect(await subjects((await copy("ownerA", "Python 2", false))[0].id)).toEqual([{ name: "Basics", same: true, topics: 1 }]);
  expect(await subjects((await copy("ownerA", "Python 3", true))[0].id)).toEqual([{ name: "Basics (Python 3)", same: false, topics: 1 }]);
  await expect(copy("ownerA", "Python 3", false)).rejects.toThrow(/courses_institute_id_name/);
});

test("a plan can limit branches and the files of teachers, but not the work of students", async () => {
  const [{ id }] = await own("insert into plans (name, student_limit, monthly_paise, branch_limit, storage_gb) values ('Small', 100, 100, 2, 1) returning id");
  await own("update subscriptions set plan_id = $1 where institute_id = $2", [id, p.instituteA]);
  await expect(p.createBranch("ownerA", p.instituteA, "A3")).rejects.toThrow(/branch_limit/);
  await run("ownerA", "update branches set is_active = false where id = $1", [p.branchA2]);
  await p.createBranch("ownerA", p.instituteA, "A3");
  await expect(run("ownerA", "update branches set is_active = true where id = $1", [p.branchA2])).rejects.toThrow(/branch_limit/);
  await addFile("teacherA1");
  expect(Number((await run("ownerA", "select get_storage($1) as size", [p.instituteA]))[0].size)).toBe(203 * 3);
  expect((await run("adminA1", "select get_storage($1) as size", [p.instituteA]))[0]?.size ?? null).toBe(null);
});
