/** Tries to give, change and read certificates without the right to. */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { addClasses, createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let { member, batch, otherBatch } = {} as Awaited<ReturnType<typeof addClasses>>;

const run = (person: string, query: string, values: unknown[] = []) =>
  people.as(person, async (db) => (await db.query(query, values)).rows, true);
const give = async (person: string, students: string[], id = batch) =>
  (await run(person, "select issue_certificates($1, $2) as given", [id, students.map((name) => member[name])]))[0].given;

beforeAll(async () => {
  people = await createPeople();
  ({ member, batch, otherBatch } = await addClasses(people));
}, 60_000);
afterAll(() => people?.close());

describe("certificates", () => {
  test("only the owner and the branch admin give them, once to each student of the batch", async () => {
    for (const person of ["teacherA1", "adminA2", "studentA1", "ownerB", "outsider"]) {
      await expect(give(person, ["studentA1"]), person).rejects.toThrow(/not_allowed/);
    }
    // The teacher and the student of another batch are left out.
    expect(await give("adminA1", ["studentA1", "studentA1", "studentA1c", "teacherA1"])).toBe(1);
    expect(await give("ownerA", ["studentA1", "studentA1b"])).toBe(1);
    expect(await give("ownerA", ["studentA1c"], otherBatch)).toBe(1);
    const { rows } = await people.owner.query("select number, course_name from certificates order by number");
    expect(rows).toEqual([
      { number: "C-00001", course_name: "Python" }, { number: "C-00002", course_name: "Python" }, { number: "C-00003", course_name: "Design" },
    ]);
  });

  test("two people giving at the same moment never use one number twice", async () => {
    await run("ownerA", "update certificates set cancelled_at = now() where cancelled_at is null");
    await Promise.all([give("ownerA", ["studentA1"]), give("adminA1", ["studentA1b"]), give("ownerA", ["studentA1c"], otherBatch)]);
    const { rows } = await people.owner.query("select count(*)::int as all, count(distinct number)::int as numbers from certificates");
    expect(rows[0]).toEqual({ all: 6, numbers: 6 });
  });

  test("a student reads their own, and a visitor needs the code", async () => {
    expect(await people.count("studentA1", "select 1 from certificates where cancelled_at is null")).toBe(1);
    expect(await people.count("teacherA1", "select 1 from certificates where cancelled_at is null")).toBe(2);
    for (const person of ["ownerB", "outsider", "adminA2"]) expect(await people.count(person, "select 1 from certificates"), person).toBe(0);
    const { rows } = await people.owner.query("select code from certificates where cancelled_at is null and membership_id = $1", [member.studentA1]);
    expect(await run("outsider", "select name, is_cancelled from get_certificate($1)", [rows[0].code])).toEqual([{ name: "studentA1", is_cancelled: false }]);
    expect(await run("outsider", "select name from get_certificate('C-00001')")).toEqual([]);
  });

  test("it can be cancelled once and never changed", async () => {
    const { rows } = await people.owner.query("select id from certificates where cancelled_at is null and membership_id = $1", [member.studentA1]);
    const cancel = "update certificates set cancelled_at = now() where id = $1";
    for (const person of ["teacherA1", "studentA1", "ownerB"]) expect(await people.count(person, cancel, [rows[0].id]), person).toBe(0);
    await expect(run("ownerA", "update certificates set name = 'Other' where id = $1", [rows[0].id])).rejects.toThrow(/permission denied/);
    await run("adminA1", cancel, [rows[0].id]);
    await expect(run("adminA1", cancel, [rows[0].id])).rejects.toThrow(/already_cancelled/);
  });
});
