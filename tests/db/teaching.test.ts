/** Tries to reach courses, batches and progress that belong to someone else. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let { as, count, owner } = {} as typeof people;
let { instituteA, branchA1, branchA2, instituteB, branchB1 } = {} as typeof people;

let member: Record<string, string>;
let courseA: string, otherCourse: string, courseB: string;
let topicA: string, otherTopic: string;
let batchA1: string, batchA2: string, emptyBatch: string;

const tables = [
  "courses", "subjects", "course_subjects", "chapters", "topics",
  "batches", "batch_members", "topic_progress", "batch_notes", "batch_roster",
];

const insert = (person: string, table: string, row: Record<string, unknown>, keep = false) =>
  as(
    person,
    async (db) => {
      const names = Object.keys(row);
      await db.query(
        `insert into ${table} (${names}) values (${names.map((_, index) => `$${index + 1}`)})`,
        Object.values(row),
      );
      return row.id as string;
    },
    keep,
  );
const add = (person: string, table: string, row: Record<string, unknown>) =>
  insert(person, table, { id: randomUUID(), ...row }, true);

async function addCourse(person: string, instituteId: string, name: string) {
  const course = await add(person, "courses", { institute_id: instituteId, name });
  const subject = await add(person, "subjects", { institute_id: instituteId, name: `${name} subject` });
  await add(person, "course_subjects", { institute_id: instituteId, course_id: course, subject_id: subject, position: 1 });
  const chapter = await add(person, "chapters", { institute_id: instituteId, subject_id: subject, name: "One", position: 1 });
  const topic = await add(person, "topics", {
    institute_id: instituteId, subject_id: subject, chapter_id: chapter, name: "Start", position: 1,
  });
  return { course, topic };
}

const batch = (person: string, instituteId: string, branchId: string, course: string, name: string) => ({
  id: randomUUID(), institute_id: instituteId, branch_id: branchId, course_id: course, name, created_by: person,
  starts_on: "2027-01-04", weekdays: [1, 3], starts_at: "09:00", ends_at: "10:30",
});
const place = (batchId: string, person: string, branchId = branchA1) => ({
  institute_id: instituteA, branch_id: branchId, batch_id: batchId, membership_id: member[person],
});
const progress = (batchId: string, topic: string) => ({
  institute_id: instituteA, branch_id: branchA1, batch_id: batchId, topic_id: topic, completed_on: "2027-01-05",
});

beforeAll(async () => {
  people = await createPeople();
  ({ as, count, owner } = people);
  ({ instituteA, branchA1, branchA2, instituteB, branchB1 } = people);
  await people.addUser("teacherA1b");
  await people.addUser("studentA1b");
  await people.join("adminA1", "teacherA1b", "teacher", instituteA, branchA1);
  await people.join("adminA1", "studentA1b", "student", instituteA, branchA1);
  const { rows } = await owner.query("select id, user_id from memberships");
  member = Object.fromEntries(rows.map((row) => [row.user_id, row.id]));

  ({ course: courseA, topic: topicA } = await addCourse("ownerA", instituteA, "Python"));
  ({ course: otherCourse, topic: otherTopic } = await addCourse("ownerA", instituteA, "Design"));
  ({ course: courseB } = await addCourse("ownerB", instituteB, "Maths"));

  // The teacher makes their own batch. The branch admin fills it.
  batchA1 = await insert("teacherA1", "batches", batch("teacherA1", instituteA, branchA1, courseA, "Morning"), true);
  await add("adminA1", "batch_members", place(batchA1, "studentA1"));
  await add("adminA1", "batch_members", place(batchA1, "studentA1b"));
  await add("teacherA1", "topic_progress", progress(batchA1, topicA));
  await add("teacherA1", "batch_notes", {
    institute_id: instituteA, branch_id: branchA1, batch_id: batchA1, title: "Slides", url: "https://example.com/slides",
  });
  batchA2 = await insert("adminA2", "batches", batch("adminA2", instituteA, branchA2, otherCourse, "Evening"), true);
  emptyBatch = await insert("teacherA1", "batches", batch("teacherA1", instituteA, branchA1, courseA, "Weekend"), true);
  await insert("ownerB", "batches", batch("ownerB", instituteB, branchB1, courseB, "Morning"), true);
}, 60_000);

afterAll(() => people?.close());

describe("reading", () => {
  test.each(tables)("%s shows nothing without a place in the institute", async (table) => {
    expect(await count("ownerA", `select * from ${table}`)).toBeGreaterThan(0);
    for (const person of [null, "outsider"]) expect(await count(person, `select * from ${table}`)).toBe(0);
    expect(await count("ownerB", `select * from ${table} where institute_id = $1`, [instituteA])).toBe(0);
  });

  test("a branch admin and a teacher see only their own batches", async () => {
    const seen = async (person: string) =>
      as(person, async (db) => (await db.query("select id from batches")).rows.map((row) => row.id).sort());
    expect(await seen("adminA1")).toEqual([batchA1, emptyBatch].sort());
    expect(await seen("adminA2")).toEqual([batchA2]);
    expect(await seen("teacherA1")).toEqual([batchA1, emptyBatch].sort());
    expect(await seen("teacherA1b")).toEqual([]);
    expect(await seen("studentA1")).toEqual([batchA1]);
    expect(await seen("studentA2")).toEqual([]);
  });

  test("a student sees only the courses they study, with their syllabus", async () => {
    for (const table of ["courses", "subjects", "course_subjects", "chapters", "topics"]) {
      expect(await count("studentA1", `select * from ${table}`), table).toBe(1);
      expect(await count("studentA2", `select * from ${table}`), table).toBe(0);
    }
  });

  test("a student sees their teachers, but not other students", async () => {
    const names = (person: string) =>
      as(person, async (db) => (await db.query("select name from batch_roster where batch_id = $1 order by name", [batchA1])).rows.map((row) => row.name));
    expect(await names("studentA1")).toEqual(["studentA1", "teacherA1"]);
    expect(await names("teacherA1")).toEqual(["studentA1", "studentA1b", "teacherA1"]);
    expect(await names("teacherA1b")).toEqual([]);
    expect(await count("studentA1", "select * from batch_members")).toBe(1);
  });
});

describe("changing", () => {
  test("only an owner changes courses and the syllabus", async () => {
    for (const person of ["adminA1", "teacherA1", "studentA1", "ownerB"]) {
      await expect(insert(person, "courses", { institute_id: instituteA, name: "Fake" })).rejects.toThrow(/row-level security/);
      for (const table of ["courses", "subjects", "chapters", "topics"]) {
        expect(await count(person, `update ${table} set name = 'Changed' where institute_id = $1`, [instituteA])).toBe(0);
      }
    }
  });

  test("a course cannot take a subject from another customer", async () => {
    const { rows } = await owner.query("select id from subjects where institute_id = $1", [instituteB]);
    await expect(
      insert("ownerA", "course_subjects", { institute_id: instituteA, course_id: courseA, subject_id: rows[0].id, position: 2 }),
    ).rejects.toThrow(/foreign key/);
  });

  test("a batch can be made only in your own branch, in your own name, for your institute's course", async () => {
    const make = (person: string, branch: string, course = courseA, creator = person) =>
      insert(person, "batches", batch(creator, instituteA, branch, course, "New"));
    await expect(make("teacherA1", branchA1)).resolves.toBeDefined();
    await expect(make("teacherA1", branchA2)).rejects.toThrow(/row-level security/);
    await expect(make("adminA1", branchA2)).rejects.toThrow(/row-level security/);
    await expect(make("studentA1", branchA1)).rejects.toThrow(/row-level security/);
    await expect(make("ownerB", branchA1)).rejects.toThrow(/row-level security/);
    await expect(make("adminA1", branchA1, courseA, "teacherA1")).rejects.toThrow(/row-level security/);
    await expect(make("adminA1", branchA1, courseB)).rejects.toThrow(/foreign key/);
  });

  test("a batch takes only teachers and students of its own branch", async () => {
    await expect(insert("adminA1", "batch_members", place(emptyBatch, "studentA1"))).resolves.not.toThrow();
    await expect(insert("ownerA", "batch_members", place(emptyBatch, "studentA2"))).rejects.toThrow(/foreign key/);
    await expect(insert("adminA1", "batch_members", place(emptyBatch, "adminA1"))).rejects.toThrow(/row-level security/);
    await expect(insert("adminA2", "batch_members", place(emptyBatch, "studentA1"))).rejects.toThrow(/row-level security/);
    await expect(insert("studentA1", "batch_members", place(emptyBatch, "studentA1"))).rejects.toThrow(/row-level security/);
  });

  test("a teacher can group students they already teach, and nobody else", async () => {
    await expect(insert("teacherA1", "batch_members", place(emptyBatch, "studentA1"))).resolves.not.toThrow();
    await expect(insert("teacherA1", "batch_members", place(emptyBatch, "teacherA1b"))).rejects.toThrow(/row-level security/);
    await people.addUser("studentNew");
    await people.join("adminA1", "studentNew", "student", instituteA, branchA1);
    const { rows } = await owner.query("select id from memberships where user_id = 'studentNew'");
    await expect(
      insert("teacherA1", "batch_members", { ...place(emptyBatch, "studentA1"), membership_id: rows[0].id }),
    ).rejects.toThrow(/row-level security/);
    await expect(insert("teacherA1b", "batch_members", place(batchA1, "teacherA1b"))).rejects.toThrow(/row-level security/);
    expect(await count("teacherA1", "update batch_members set is_active = false")).toBe(0);
  });

  test("only the batch's teacher or its managers mark topics, and only topics of its course", async () => {
    await expect(insert("teacherA1", "topic_progress", progress(emptyBatch, topicA))).resolves.not.toThrow();
    await expect(insert("teacherA1", "topic_progress", progress(emptyBatch, otherTopic))).rejects.toThrow(/row-level security/);
    for (const person of ["teacherA1b", "studentA1", "adminA2", "ownerB"]) {
      await expect(insert(person, "topic_progress", progress(emptyBatch, topicA))).rejects.toThrow(/row-level security/);
      expect(await count(person, "update topic_progress set completed_on = null where batch_id = $1", [batchA1])).toBe(0);
      expect(await count(person, "update batch_notes set is_active = false where batch_id = $1", [batchA1])).toBe(0);
      expect(await count(person, "update batches set name = 'Changed' where id = $1", [batchA1])).toBe(0);
    }
  });

  test("a note's link must be a secure web address", async () => {
    await expect(
      insert("teacherA1", "batch_notes", {
        institute_id: instituteA, branch_id: branchA1, batch_id: batchA1, title: "Bad", url: "javascript:alert(1)",
      }),
    ).rejects.toThrow(/check constraint/);
  });

  test("a person taken out of a batch, or whose access is stopped, loses sight of it", async () => {
    for (const change of [
      `update batch_members set is_active = false where membership_id = '${member.studentA1b}'`,
      `update memberships set status = 'suspended' where id = '${member.studentA1b}'`,
    ]) {
      await as("adminA1", async (db) => {
        expect((await db.query(change)).rowCount).toBe(1);
        await db.query("select set_config('app.user_id', 'studentA1b', true)");
        for (const table of ["batches", "courses", "topics", "topic_progress", "batch_notes"]) {
          expect((await db.query(`select * from ${table}`)).rowCount, table).toBe(0);
        }
      });
    }
  });

  test("nothing can be deleted or moved to another batch", async () => {
    for (const table of tables) await expect(count("ownerA", `delete from ${table}`)).rejects.toThrow(/permission denied|cannot delete from view/);
    await expect(count("ownerA", "update batches set branch_id = $1", [branchA2])).rejects.toThrow(/permission denied/);
    await expect(count("ownerA", "update batch_members set batch_id = $1", [batchA2])).rejects.toThrow(/permission denied/);
  });
});

test("batch changes are recorded for the owner and that branch's admin", async () => {
  const query = "select subject, context from audit_entries where entity_type = 'batch_member' and subject = 'studentA1'";
  const rows = (person: string) => as(person, async (db) => (await db.query(query)).rows);
  expect(await rows("ownerA")).toEqual([{ subject: "studentA1", context: "Morning" }]);
  expect(await rows("adminA1")).toHaveLength(1);
  expect(await rows("adminA2")).toEqual([]);
  expect(await rows("teacherA1")).toEqual([]);
});
