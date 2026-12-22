/** Tries to see or change assignments, work and marks that belong to someone else, or at the wrong time. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let { as, count, owner } = {} as typeof people;
let { instituteA, branchA1 } = {} as typeof people;
let member: Record<string, string>;
let batch: string, otherBatch: string, topic: string;
let assignment: string;

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(200, 32)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

const run = (person: string, query: string, values: unknown[] = [], keep = true) =>
  as(person, async (db) => (await db.query(query, values)).rows, keep);
const add = async (person: string, table: string, row: Record<string, unknown>) => {
  const full = { id: randomUUID(), ...row };
  const names = Object.keys(full);
  await run(person, `insert into ${table} (${names}) values (${names.map((_, index) => `$${index + 1}`)})`, Object.values(full));
  return full.id;
};
const give = (person: string, row: Record<string, unknown> = {}) =>
  add(person, "assignments", {
    institute_id: instituteA, branch_id: branchA1, batch_id: batch, name: "Loops", max_marks: 20,
    due_at: new Date(Date.now() + 86_400_000), created_by: person, ...row,
  });
const attach = (person: string, content = JPEG, kind = "jpeg", id = assignment) =>
  run(person, "select add_assignment_file($1, 'page.jpg', $2, $3) as id", [id, kind, content]).then((rows) => rows[0].id as string);
const handIn = (person: string, answer: string | null = null, id = assignment) =>
  run(person, "select hand_in_work($1, $2)", [id, answer]);
const takeBack = (person: string, id = assignment) => run(person, "select take_back_work($1)", [id]);
const work = async (student = "studentA1", id = assignment) =>
  (await owner.query("select * from submissions where assignment_id = $1 and membership_id = $2", [id, member[student]])).rows[0];
const mark = async (person: string, marks: number | null, feedback: string | null = null, seen?: Date | null, student = "studentA1") =>
  run(person, "select mark_work($1, $2, $3, $4, $5)", [
    assignment, member[student], marks, feedback, seen === undefined ? (await work(student))?.handed_in_at : seen,
  ]);
const overdue = (allowLate: boolean) =>
  run("teacherA1", "update assignments set due_at = now() - interval '1 minute', allow_late = $2 where id = $1", [assignment, allowLate]);

beforeAll(async () => {
  people = await createPeople();
  ({ as, count, owner } = people);
  ({ instituteA, branchA1 } = people);
  for (const [name, role] of [["teacherA1b", "teacher"], ["studentA1b", "student"], ["studentA1c", "student"]]) {
    await people.addUser(name);
    await people.join("adminA1", name, role, instituteA, branchA1);
  }
  const { rows } = await owner.query("select id, user_id from memberships");
  member = Object.fromEntries(rows.map((row) => [row.user_id, row.id]));

  const course = await add("ownerA", "courses", { institute_id: instituteA, name: "Python" });
  const subject = await add("ownerA", "subjects", { institute_id: instituteA, name: "Basics" });
  await add("ownerA", "course_subjects", { institute_id: instituteA, course_id: course, subject_id: subject, position: 1 });
  const chapter = await add("ownerA", "chapters", { institute_id: instituteA, subject_id: subject, name: "One", position: 1 });
  topic = await add("ownerA", "topics", { institute_id: instituteA, subject_id: subject, chapter_id: chapter, name: "Loops", position: 1 });
  const unused = await add("ownerA", "courses", { institute_id: instituteA, name: "Design" });
  const makeBatch = (name: string, courseId: string) =>
    add("adminA1", "batches", {
      institute_id: instituteA, branch_id: branchA1, course_id: courseId, name, created_by: "adminA1",
      starts_on: "2027-01-04", weekdays: [1], starts_at: "09:00", ends_at: "10:00",
    });
  batch = await makeBatch("Morning", course);
  otherBatch = await makeBatch("Evening", unused);
  const place = (batchId: string, person: string) =>
    add("adminA1", "batch_members", { institute_id: instituteA, branch_id: branchA1, batch_id: batchId, membership_id: member[person] });
  for (const person of ["teacherA1", "studentA1", "studentA1b"]) await place(batch, person);
  for (const person of ["teacherA1b", "studentA1c"]) await place(otherBatch, person);
}, 60_000);

beforeEach(async () => {
  assignment = await give("teacherA1");
});
afterAll(() => people?.close());

describe("giving an assignment", () => {
  test("only those who lead the batch can give or change one, in their own name", async () => {
    for (const person of ["ownerA", "adminA1"]) await expect(give(person)).resolves.toBeDefined();
    for (const person of ["teacherA1b", "adminA2", "studentA1", "ownerB"]) {
      await expect(give(person), person).rejects.toThrow(/row-level security/);
      expect(await count(person, "update assignments set name = 'Changed'"), person).toBe(0);
    }
    await expect(give("teacherA1", { created_by: "adminA1" })).rejects.toThrow(/row-level security/);
  });

  test("its topic must be in the batch's course", async () => {
    await expect(give("teacherA1", { topic_id: topic })).resolves.toBeDefined();
    await expect(give("adminA1", { topic_id: topic, batch_id: otherBatch })).rejects.toThrow(/row-level security/);
    await expect(run("teacherA1", "update assignments set topic_id = $1", [randomUUID()])).rejects.toThrow(/row-level security/);
  });

  test("students of the batch see it, but never the marking guide, and not once it is removed", async () => {
    await run("teacherA1", "insert into assignment_guides (assignment_id, batch_id, guide) values ($1, $2, 'Two marks each')", [assignment, batch]);
    const see = (person: string, table: string, column: string) => count(person, `select 1 from ${table} where ${column} = $1`, [assignment]);
    expect(await see("studentA1", "assignments", "id")).toBe(1);
    expect(await see("studentA1", "assignment_guides", "assignment_id")).toBe(0);
    expect(await see("teacherA1", "assignment_guides", "assignment_id")).toBe(1);
    for (const person of ["studentA1c", "teacherA1b", "adminA2", "ownerB", "outsider"]) {
      expect(await see(person, "assignments", "id"), person).toBe(0);
      expect(await see(person, "assignment_guides", "assignment_id"), person).toBe(0);
    }
    await attach("teacherA1", PDF, "pdf");
    expect(await see("studentA1", "assignment_files", "assignment_id")).toBe(1);
    await run("teacherA1", "update assignments set is_active = false where id = $1", [assignment]);
    expect(await see("studentA1", "assignments", "id")).toBe(0);
    expect(await see("studentA1", "assignment_files", "assignment_id")).toBe(0);
    await expect(handIn("studentA1", "x")).rejects.toThrow(/not_allowed/);
  });
});

describe("handing in", () => {
  test("the teacher sees work only once it is handed in, and other students never do", async () => {
    await attach("studentA1");
    const files = "select 1 from assignment_files where assignment_id = $1";
    const works = "select 1 from submissions where assignment_id = $1";
    for (const query of [files, works]) {
      expect(await count("studentA1", query, [assignment])).toBe(1);
      for (const person of ["teacherA1", "ownerA", "studentA1b"]) expect(await count(person, query, [assignment]), person).toBe(0);
    }
    await handIn("studentA1");
    for (const query of [files, works]) {
      for (const person of ["teacherA1", "adminA1", "ownerA"]) expect(await count(person, query, [assignment]), person).toBe(1);
      for (const person of ["studentA1b", "teacherA1b", "adminA2", "ownerB"]) expect(await count(person, query, [assignment]), person).toBe(0);
    }
  });

  test("handed-in work cannot change until the student takes it back", async () => {
    await expect(handIn("studentA1", "  ")).rejects.toThrow(/nothing_to_hand_in/);
    const file = await attach("studentA1");
    await handIn("studentA1", "See page 1");
    await expect(attach("studentA1")).rejects.toThrow(/already_handed_in/);
    await expect(run("studentA1", "select remove_assignment_file($1)", [file])).rejects.toThrow(/already_handed_in/);
    await expect(handIn("studentA1", "Again")).rejects.toThrow(/already_handed_in/);
    await takeBack("studentA1");
    expect(await work()).toMatchObject({ status: "draft", handed_in_at: null });
    await run("studentA1", "select remove_assignment_file($1)", [file]);
    await handIn("studentA1", "Typed instead");
    expect(await work()).toMatchObject({ status: "handed_in", answer: "Typed instead", is_late: false });
  });

  test("the deadline holds, or marks the work as late", async () => {
    await handIn("studentA1", "Early");
    await overdue(false);
    await expect(takeBack("studentA1")).rejects.toThrow(/too_late/);
    await expect(handIn("studentA1b", "Late")).rejects.toThrow(/too_late/);
    await expect(attach("studentA1b")).rejects.toThrow(/too_late/);
    await overdue(true);
    await handIn("studentA1b", "Late");
    expect((await work("studentA1b")).is_late).toBe(true);
    expect((await work()).is_late).toBe(false);
  });

  test("only students of the batch can hand in or add files", async () => {
    for (const person of ["studentA1c", "studentA2", "teacherA1b", "ownerB", "outsider"]) {
      await expect(handIn(person, "x"), person).rejects.toThrow(/not_allowed/);
      await expect(attach(person), person).rejects.toThrow(/not_allowed/);
    }
    await expect(handIn("teacherA1", "x")).rejects.toThrow(/not_allowed/);
  });

  test("nobody removes a file of someone else", async () => {
    const question = await attach("teacherA1", PDF, "pdf");
    const mine = await attach("studentA1");
    const remove = (person: string, id: string) => run(person, "select remove_assignment_file($1)", [id]);
    await expect(remove("studentA1", question)).rejects.toThrow(/not_allowed/);
    await expect(remove("teacherA1b", question)).rejects.toThrow(/not_allowed/);
    await expect(remove("studentA1b", mine)).rejects.toThrow(/not_allowed/);
    await expect(remove("teacherA1", mine)).rejects.toThrow(/not_allowed/);
    await expect(remove("studentA1", randomUUID())).rejects.toThrow(/not_allowed/);
    await remove("teacherA1", question);
    await remove("studentA1", mine);
  });

  test("a file must be what it says, and there is a limit", async () => {
    await expect(attach("studentA1", PDF, "jpeg")).rejects.toThrow(/check constraint/);
    await expect(attach("studentA1", Buffer.from(`<script>${" ".repeat(200)}`), "pdf")).rejects.toThrow(/check constraint/);
    await expect(attach("studentA1", Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]))).rejects.toThrow(/check constraint/);
    for (let page = 0; page < 10; page++) await attach("studentA1");
    await expect(attach("studentA1")).rejects.toThrow(/too_many_files/);
  });

  test("the tables themselves cannot be written by hand", async () => {
    await handIn("studentA1", "Done");
    for (const query of [
      "update submissions set marks = 20, status = 'returned'",
      "insert into submissions (institute_id) values (null)",
      "delete from submissions",
      "delete from assignment_files",
      "insert into assignment_files (institute_id) values (null)",
      "delete from assignments",
    ]) {
      for (const person of ["studentA1", "teacherA1"]) await expect(count(person, query), query).rejects.toThrow(/permission denied/);
    }
  });
});

describe("marking", () => {
  test("only those who lead the batch give marks, within the highest marks", async () => {
    await handIn("studentA1", "Done");
    for (const person of ["studentA1", "teacherA1b", "adminA2", "ownerB"]) await expect(mark(person, 20), person).rejects.toThrow(/not_allowed/);
    await expect(mark("teacherA1", 20.5)).rejects.toThrow(/marks_too_high/);
    await expect(mark("teacherA1", -1)).rejects.toThrow(/check constraint/);
    await mark("teacherA1", 17.5, "Good");
    expect(await work()).toMatchObject({ status: "returned", marks: "17.50", feedback: "Good", marked_by: "teacherA1" });
    expect(await count("studentA1", "select 1 from submissions where marks = 17.5 and assignment_id = $1", [assignment])).toBe(1);
    await expect(takeBack("studentA1")).rejects.toThrow(/already_marked/);
    await expect(run("teacherA1", "update assignments set max_marks = 10 where id = $1", [assignment])).rejects.toThrow(/marks_given/);
  });

  test("marks never land on work the teacher has not seen", async () => {
    await handIn("studentA1", "First");
    const seen = (await work()).handed_in_at;
    await takeBack("studentA1");
    await expect(mark("teacherA1", 5, null, seen)).rejects.toThrow(/work_changed/);
    await handIn("studentA1", "Second");
    await expect(mark("teacherA1", 5, null, seen)).rejects.toThrow(/work_changed/);
    await expect(mark("teacherA1", 5, null, null)).rejects.toThrow(/work_changed/);
    await mark("teacherA1", 5);
  });

  test("work asked for again is accepted after the deadline, without becoming late", async () => {
    await handIn("studentA1", "First");
    await expect(mark("teacherA1", null)).rejects.toThrow(/say_what_to_change/);
    await mark("teacherA1", null, "Show your steps");
    await overdue(false);
    await attach("studentA1");
    await handIn("studentA1", "Second");
    await takeBack("studentA1");
    expect((await work()).status).toBe("redo");
    await handIn("studentA1", "Third");
    expect(await work()).toMatchObject({ status: "handed_in", is_late: false });
    await mark("teacherA1", 12);
  });

  test("work on paper can be marked, for students of the batch only", async () => {
    await mark("teacherA1", 9, null, null, "studentA1b");
    expect(await work("studentA1b")).toMatchObject({ status: "returned", handed_in_at: null });
    await expect(mark("teacherA1", 9, null, null, "studentA1c")).rejects.toThrow(/not_allowed/);
    await expect(mark("teacherA1", null, "Do it", null, "studentA1")).rejects.toThrow(/say_what_to_change/);
  });

  test("a correction of marks is recorded, the first marks are not", async () => {
    await handIn("studentA1", "Done");
    await mark("teacherA1", 10);
    const recorded = () => count("ownerA", "select 1 from audit_entries where entity_type = 'submission' and entity_id = $1", [workId]);
    const workId = (await work()).id;
    expect(await recorded()).toBe(0);
    await mark("teacherA1", 11);
    expect(await recorded()).toBe(1);
  });
});
