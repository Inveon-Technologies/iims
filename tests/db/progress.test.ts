/** Counts the points and marks of a student from rows that are put straight into the tables. */
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, expect, test } from "vitest";
import { loadStudentProgress } from "@/lib/progress";
import type { Transaction } from "@/db/as-user";
import { addClasses, createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let { member, batch } = {} as Awaited<ReturnType<typeof addClasses>>;
let place: { institute: string; branch: string; by: string };

const load = (person: string, student = "studentA1") =>
  people.as(person, (db) => loadStudentProgress(drizzle(db) as unknown as Transaction, place.institute, [member[student]], "Asia/Kolkata", batch));

beforeAll(async () => {
  people = await createPeople();
  ({ member, batch } = await addClasses(people));
  const db = await people.owner.connect();
  const id = async (query: string, values: unknown[]) => (await db.query(`${query} returning id`, values)).rows[0].id as string;
  place = (await db.query("select institute_id as institute, branch_id as branch, created_by as by from batches where id = $1", [batch])).rows[0];
  const { institute, branch, by } = place;
  const student = member.studentA1;
  try {
    // The rules for who may write are tested elsewhere. Here the rows are placed as they would end up.
    await db.query("set session_replication_role = replica");
    for (const [day, status] of [["2026-07-01", "present"], ["2026-07-02", "present"], ["2026-07-03", "absent"], ["2026-07-04", "waiting"]]) {
      const session = await id("insert into class_sessions (institute_id, branch_id, batch_id, held_on, opened_by) values ($1, $2, $3, $4, $5)", [institute, branch, batch, day, by]);
      await db.query(
        "insert into attendance (institute_id, branch_id, batch_id, session_id, membership_id, method, status, name, flags) values ($1, $2, $3, $4, $5, 'selfie', $6, 'Student', '{}')",
        [institute, branch, batch, session, student, status],
      );
    }
    // On time with 15 of 20, late and not marked yet, and a draft.
    for (const [name, status, late, marks] of [["On time", "returned", false, 15], ["Late", "handed_in", true, null], ["Draft", "draft", false, null]]) {
      const assignment = await id(
        "insert into assignments (institute_id, branch_id, batch_id, name, max_marks, due_at, created_by) values ($1, $2, $3, $4, 20, now(), $5)", [institute, branch, batch, name, by],
      );
      await db.query(
        `insert into submissions (institute_id, branch_id, batch_id, assignment_id, membership_id, name, status, handed_in_at, is_late, marks)
         values ($1, $2, $3, $4, $5, 'Student', $6, $7, $8, $9)`,
        [institute, branch, batch, assignment, student, status, status === "draft" ? null : "2026-07-31T20:00:00Z", late, marks],
      );
    }
    // Online quizzes of 10 marks: 6 marks, less than nothing, and one whose results are not out.
    for (const [name, marks, released] of [["Good", 6, true], ["Guessed", -2, true], ["Not out", 10, false]]) {
      const quiz = await id(
        `insert into quizzes (institute_id, branch_id, batch_id, mode, name, opens_at, closes_at, auto_release, published_at, released_at, created_by)
         values ($1, $2, $3, 'online', $4, '2026-06-01', '2026-06-02', false, '2026-06-01', $5, $6)`, [institute, branch, batch, name, released ? "2026-06-03" : null, by],
      );
      const question = await id(
        "insert into quiz_questions (batch_id, quiz_id, question_id, position, kind, body, options, marks) values ($1, $2, gen_random_uuid(), 1, 'written', 'Why?', '{}', 10)", [batch, quiz],
      );
      const attempt = await id(
        "insert into attempts (batch_id, branch_id, quiz_id, membership_id, name, started_at, ends_at) values ($1, $2, $3, $4, 'Student', '2026-06-01', '2026-06-02')", [batch, branch, quiz, student],
      );
      const answer = await id("insert into attempt_answers (batch_id, quiz_id, attempt_id, quiz_question_id) values ($1, $2, $3, $4)", [batch, quiz, attempt, question]);
      await db.query("insert into answer_marks (answer_id, batch_id, quiz_id, attempt_id, marks) values ($1, $2, $3, $4, $5)", [answer, batch, quiz, attempt, marks]);
    }
  } finally {
    await db.query("set session_replication_role = origin");
    db.release();
  }
}, 60_000);
afterAll(() => people?.close());

test("classes, assignments and quizzes add up, and marks that are not out stay out", async () => {
  // Two classes 20, on time 10 + 8, late 5, quizzes 5 + 9 and 5 + 0.
  const seen = await load("studentA1");
  expect(seen.points).toBe(62);
  expect(seen.presence).toEqual({ present: 2, total: 3 });
  expect(seen.marked.map(({ name, percent }) => [name, percent]).sort()).toEqual([["Good", 60], ["Guessed", 0], ["On time", 75]]);
  // Handed in on 31 July at 20:00 UTC, which is already August in India.
  expect(seen.months).toEqual([{ key: "2026-06", count: 2, percent: 30 }, { key: "2026-08", count: 1, percent: 75 }]);
});

test("the teacher and the owner see the same numbers, and others see nothing", async () => {
  for (const person of ["teacherA1", "ownerA"]) expect((await load(person)).points, person).toBe(62);
  for (const person of ["studentA1b", "ownerB", "outsider"]) {
    const seen = await load(person);
    expect([seen.points, seen.marked.length, seen.presence.total], person).toEqual([0, 0, 0]);
  }
});
