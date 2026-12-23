/** The assistant suggests, a teacher decides, and students never see a suggestion. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { addClasses, createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let assignment: string, member: Record<string, string>;

const run = (person: string | null, query: string, values: unknown[] = [], keep = false) =>
  people.as(person, async (db) => (await db.query(query, values)).rows, keep);
const ask = async (person: string, who: string | null = null, limit = 100, keep = false) =>
  (await run(person, "select request_checks($1, $2, $3) as made", [assignment, who && member[who], limit], keep))[0].made;
const switchTo = (isOn: boolean) =>
  run("ownerA", `insert into ai_settings (institute_id, is_on) values ($1, $2) on conflict (institute_id) do update set is_on = excluded.is_on`,
    [people.instituteA, isOn], true);
const claim = () => run(null, "select * from claim_checks(5)", [], true);
const finish = (id: string, marks: number | null, problem: string | null = null, retry: string | null = null) =>
  run(null, "select finish_check($1, $2, 'Good work', 'Point 1: yes', true, $3, $4)", [id, marks, problem, retry], true);
const pdf = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(500, 1)]);

beforeAll(async () => {
  people = await createPeople();
  const classes = await addClasses(people);
  member = classes.member;
  assignment = (await run("teacherA1",
    `insert into assignments (institute_id, branch_id, batch_id, name, max_marks, due_at, created_by)
     values ($1, $2, $3, 'Loops', 10, now() + interval '1 day', 'teacherA1') returning id`,
    [people.instituteA, people.branchA1, classes.batch], true))[0].id;
  await run("teacherA1", "insert into assignment_guides (assignment_id, batch_id, guide) values ($1, $2, 'Two marks each')", [assignment, classes.batch], true);
  await run("teacherA1", "select add_assignment_file($1, 'q.pdf', 'pdf', $2)", [assignment, pdf], true);
  await run("studentA1", "select add_assignment_file($1, 'a.pdf', 'pdf', $2)", [assignment, pdf], true);
  await run("studentA1", "select hand_in_work($1, 'My answer')", [assignment], true);
  await run("studentA1b", "select hand_in_work($1, 'Mine too')", [assignment], true);
}, 60_000);
afterAll(() => people?.close());

test("nothing is checked until the owner turns it on, and only teachers of the batch ask", async () => {
  await expect(ask("teacherA1")).rejects.toThrow("ai_off");
  await expect(run("adminA1", "insert into ai_settings (institute_id, is_on) values ($1, true)", [people.instituteA])).rejects.toThrow(/row-level security/);
  await switchTo(true);
  for (const person of ["teacherA1b", "studentA1", "ownerB", "adminA2"]) await expect(ask(person)).rejects.toThrow(/privilege/);
  await expect(ask("teacherA1", null, 0)).rejects.toThrow("ai_limit");
  expect(await ask("teacherA1", null, 1)).toBe(1);
  expect(await ask("teacherA1", null, 100, true)).toBe(2);
  expect(await ask("teacherA1")).toBe(0);
});

test("the assistant gets the work and the guide but no names, and its marks stay in range", async () => {
  const [first, second] = (await claim()).sort((a, b) => b.answer.localeCompare(a.answer));
  expect(first).toMatchObject({ title: "Loops", guide: "Two marks each", answer: "My answer", max_marks: 10, is_current: true, work_bytes: "505" });
  expect(JSON.stringify([first, second])).not.toMatch(/student/i);
  const files = async (max: number) => (await run(null, "select is_work, kind from check_files($1, $2)", [first.id, max]));
  expect(await files(5000)).toEqual([{ is_work: true, kind: "pdf" }, { is_work: false, kind: "pdf" }]);
  expect(await files(600)).toEqual([{ is_work: true, kind: "pdf" }]);
  await finish(first.id, 99);
  await finish(second.id, null, "Busy", new Date(Date.now() - 1000).toISOString());
  const [again] = await claim();
  expect(again).toMatchObject({ id: second.id, attempts: 2 });
  await finish(again.id, null, "Unreadable");
  const seen = "select marks::float, status, problem from work_checks order by status";
  expect(await run("teacherA1", seen)).toEqual([{ marks: 10, status: "done", problem: null }, { marks: null, status: "failed", problem: "Unreadable" }]);
  for (const person of ["studentA1", "studentA1b", "teacherA1b", "ownerB", null]) expect(await run(person, seen), String(person)).toEqual([]);
  // The student's work has no marks yet.
  expect(await run("studentA1", "select status, marks, feedback from submissions")).toEqual([{ status: "handed_in", marks: null, feedback: null }]);
});

test("a failed check can be asked again and does not count, and changed or switched-off work is not sent", async () => {
  expect((await run("teacherA1", "select ai_checks_used($1) as used", [people.instituteA]))[0].used).toBe(1);
  expect((await run("ownerB", "select ai_checks_used($1) as used", [people.instituteA]))[0].used).toBe(0);
  expect(await ask("teacherA1", null, 100, true)).toBe(1);
  await run("studentA1b", "select take_back_work($1)", [assignment], true);
  const [taken] = await claim();
  expect(taken.is_current).toBe(false);
  await finish(taken.id, null, "Changed");
  expect(await ask("teacherA1", "studentA1", 100, true)).toBe(1);
  await switchTo(false);
  expect((await claim())[0].is_current).toBe(false);
});
