/** Tries to get the link of a class too early or from another batch, and to read who asked or what others said. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { addClasses, createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let { batch } = {} as Awaited<ReturnType<typeof addClasses>>;
let lesson: string;

const run = (person: string, query: string, values: unknown[] = []) =>
  people.as(person, async (db) => (await db.query(query, values)).rows, true);
const count = (person: string, query: string, values: unknown[] = []) => people.count(person, query, values);
const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const plan = async (person: string, from = -10, until = 50) => {
  const id = randomUUID();
  await run(
    person,
    `insert into live_classes (id, institute_id, branch_id, batch_id, name, starts_at, ends_at, is_online, created_by)
     values ($1, $2, $3, $4, 'Loops', $5, $6, true, $7)`,
    [id, people.instituteA, people.branchA1, batch, soon(from), soon(until), person],
  );
  await run(person, "insert into live_class_links (class_id, batch_id, link) values ($1, $2, 'https://meet.example.com/abc')", [id, batch]);
  return id;
};
const join = (person: string, id = lesson) => run(person, "select join_live_class($1) as link", [id]);
const ask = (person: string) => run(person, "select ask_in_class($1, 'Why does it stop?')", [lesson]);
const rate = (person: string, stars = 4, id = lesson) => run(person, "select give_class_feedback($1, $2, 'Clear')", [id, stars]);

beforeAll(async () => {
  people = await createPeople();
  ({ batch } = await addClasses(people));
}, 60_000);
beforeEach(async () => {
  lesson = await plan("teacherA1");
});
afterAll(() => people?.close());

describe("planned classes", () => {
  test("only those who lead the batch can plan or change one", async () => {
    for (const person of ["teacherA1b", "adminA2", "studentA1", "ownerB"]) {
      await expect(plan(person), person).rejects.toThrow(/row-level security/);
      expect(await count(person, "update live_classes set name = 'Changed' where id = $1", [lesson]), person).toBe(0);
    }
    await expect(plan("adminA1")).resolves.toBeDefined();
  });

  test("students of the batch see it, but not the link", async () => {
    const see = (person: string, table: string, column = "id") => count(person, `select 1 from ${table} where ${column} = $1`, [lesson]);
    expect(await see("studentA1", "live_classes")).toBe(1);
    expect(await see("studentA1", "live_class_links", "class_id")).toBe(0);
    for (const person of ["studentA1c", "teacherA1b", "ownerB", "outsider"]) expect(await see(person, "live_classes"), person).toBe(0);
    await run("teacherA1", "update live_classes set is_active = false where id = $1", [lesson]);
    expect(await see("studentA1", "live_classes")).toBe(0);
    await expect(join("studentA1")).rejects.toThrow(/not_allowed/);
  });

  test("joining gives the link at class time only, and is noted once", async () => {
    expect(await join("studentA1")).toEqual([{ link: "https://meet.example.com/abc" }]);
    await join("studentA1");
    expect(await count("teacherA1", "select 1 from live_class_joins where class_id = $1", [lesson])).toBe(1);
    expect(await count("studentA1b", "select 1 from live_class_joins where class_id = $1", [lesson])).toBe(0);
    for (const person of ["studentA1c", "teacherA1", "ownerB"]) await expect(join(person), person).rejects.toThrow(/not_allowed/);
    await expect(join("studentA1", await plan("teacherA1", 20, 60))).rejects.toThrow(/too_early/);
    await expect(join("studentA1", await plan("teacherA1", 10, 60))).resolves.toBeDefined();
    await expect(join("studentA1", await plan("teacherA1", -120, -40))).rejects.toThrow(/class_over/);
  });
});

describe("questions and feedback", () => {
  test("the batch reads a question and its answer, only teachers read who asked", async () => {
    await ask("studentA1");
    for (const person of ["studentA1c", "ownerB", "teacherA1"]) await expect(ask(person), person).rejects.toThrow(/not_allowed/);
    const question = "select 1 from class_questions where class_id = $1";
    const asker = "select 1 from class_question_askers a join class_questions q on q.id = a.question_id where q.class_id = $1";
    expect(await count("studentA1b", question, [lesson])).toBe(1);
    expect(await count("studentA1b", asker, [lesson])).toBe(0);
    expect(await count("studentA1", asker, [lesson])).toBe(1);
    expect(await count("teacherA1", asker, [lesson])).toBe(1);
    expect(await count("studentA1c", question, [lesson])).toBe(0);
    const answer = "update class_questions set answer = 'The condition is false.' where class_id = $1";
    expect(await count("studentA1", answer, [lesson])).toBe(0);
    await run("teacherA1", answer, [lesson]);
    expect(await run("studentA1b", "select answered_by from class_questions where class_id = $1", [lesson])).toEqual([{ answered_by: "teacherA1" }]);
    await expect(run("teacherA1", "update class_questions set body = 'Other' where class_id = $1", [lesson])).rejects.toThrow(/permission denied/);
  });

  test("feedback is one per student, and other students cannot read it", async () => {
    await rate("studentA1", 2);
    await rate("studentA1", 5);
    expect(await run("teacherA1", "select name, stars from class_feedback where class_id = $1", [lesson])).toEqual([{ name: "studentA1", stars: 5 }]);
    expect(await count("studentA1b", "select 1 from class_feedback where class_id = $1", [lesson])).toBe(0);
    await expect(rate("studentA1", 6)).rejects.toThrow(/class_feedback_stars_check/);
    await expect(rate("studentA1", 4, await plan("teacherA1", 5, 60))).rejects.toThrow(/not_started/);
    await expect(rate("studentA1c")).rejects.toThrow(/not_allowed/);
  });
});
