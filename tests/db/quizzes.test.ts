/** Tries to read answers early, answer late, and change quizzes or marks that belong to someone else. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { addClasses, createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let { as, count, owner } = {} as typeof people;
let { instituteA, branchA1, instituteB } = {} as typeof people;
let { member, subject, topic, batch, otherBatch } = {} as Awaited<ReturnType<typeof addClasses>>;
let one: string, many: string, number: string, written: string;
let quiz: string;

const run = (person: string, query: string, values: unknown[] = []) =>
  as(person, async (db) => (await db.query(query, values)).rows, true);
const add = async (person: string, table: string, row: Record<string, unknown>) => {
  const full = { id: randomUUID(), ...row };
  const names = Object.keys(full);
  await run(person, `insert into ${table} (${names}) values (${names.map((_, index) => `$${index + 1}`)})`, Object.values(full));
  return full.id;
};
const ask = (person: string, kind: string, row: Record<string, unknown> = {}) =>
  add(person, "questions", { institute_id: instituteA, subject_id: subject, kind, body: `A ${kind} question`, created_by: person, ...row });
const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const make = (person: string, row: Record<string, unknown> = {}) =>
  add(person, "quizzes", {
    institute_id: instituteA, branch_id: branchA1, batch_id: batch, mode: "online", name: "Test one",
    opens_at: soon(-1), closes_at: soon(60), minutes: 30, wrong_marks: 0.5, created_by: person, ...row,
  });
const paper = (row: Record<string, unknown> = {}) =>
  make("teacherA1", { mode: "paper", opens_at: soon(-60), closes_at: null, minutes: null, paper_marks: 50, wrong_marks: 0, auto_release: false, ...row });
const publish = (id = quiz) => run("teacherA1", "update quizzes set published_at = now() where id = $1", [id]);
const release = (id = quiz) => run("teacherA1", "update quizzes set released_at = now() where id = $1", [id]);
const pick = (person: string, questions: string[], marks = 2, id = quiz) => run(person, "select add_quiz_questions($1, $2, $3)", [id, questions, marks]);
const start = (person: string, id = quiz) => run(person, "select start_quiz($1)", [id]);
const inQuiz = async (question: string) =>
  (await owner.query("select id from quiz_questions where quiz_id = $1 and question_id = $2", [quiz, question])).rows[0].id as string;
const save = async (person: string, question: string, answer: { chosen?: number[]; number?: number; written?: string }) =>
  run(person, "select save_quiz_answer($1, $2, $3, $4)", [await inQuiz(question), answer.chosen, answer.number, answer.written]);
const finish = (person: string) => run(person, "select hand_in_quiz($1)", [quiz]);
const total = async (student = "studentA1") =>
  Number((await owner.query(
    "select sum(m.marks) as total from answer_marks m join attempts a on a.id = m.attempt_id where a.quiz_id = $1 and a.membership_id = $2",
    [quiz, member[student]],
  )).rows[0].total);
/** Moves time by changing the stored times, without the rules that guard them. */
const force = async (query: string, values: unknown[] = [quiz]) => {
  const db = await owner.connect();
  try {
    await db.query("begin");
    await db.query("set local session_replication_role = replica");
    await db.query(query, values);
    await db.query("commit");
  } finally {
    db.release();
  }
};
const closeNow = async () => {
  await force("update quizzes set opens_at = now() - interval '2 hours', closes_at = now() - interval '1 minute' where id = $1");
  await force("update attempts set ends_at = now() - interval '1 minute' where quiz_id = $1");
};

beforeAll(async () => {
  people = await createPeople();
  ({ as, count, owner } = people);
  ({ instituteA, branchA1, instituteB } = people);
  ({ member, subject, topic, batch, otherBatch } = await addClasses(people));
  one = await ask("teacherA1", "one", { options: ["a", "b", "c"], correct: [2], explanation: "Because", topic_id: topic });
  many = await ask("teacherA1", "many", { options: ["a", "b", "c"], correct: [1, 3] });
  number = await ask("teacherA1", "number", { answer: 9.8, tolerance: 0.1 });
  written = await ask("teacherA1", "written");
}, 60_000);

beforeEach(async () => {
  quiz = await make("teacherA1");
  await pick("teacherA1", [one, many, number, written]);
});
afterAll(() => people?.close());

describe("the question bank", () => {
  test("only staff of the institute can read or add questions", async () => {
    for (const person of ["ownerA", "adminA2", "teacherA1b"]) expect(await count(person, "select 1 from questions"), person).toBeGreaterThan(0);
    for (const person of ["studentA1", "ownerB", "outsider"]) {
      expect(await count(person, "select 1 from questions"), person).toBe(0);
      await expect(ask(person, "written"), person).rejects.toThrow(/row-level security/);
    }
    await expect(ask("teacherA1", "written", { created_by: "ownerA" })).rejects.toThrow(/row-level security/);
    await expect(ask("ownerB", "written", { institute_id: instituteB })).rejects.toThrow(/foreign key/);
  });

  test("a teacher changes only their own questions, an owner all", async () => {
    const change = (person: string) => count(person, "update questions set body = 'Changed' where id = $1", [one]);
    expect(await change("teacherA1")).toBe(1);
    expect(await change("ownerA")).toBe(1);
    for (const person of ["teacherA1b", "adminA1", "studentA1", "ownerB"]) expect(await change(person), person).toBe(0);
  });

  test("a question must be complete", async () => {
    for (const [kind, row] of [
      ["one", { options: ["a", "b"], correct: [1, 2] }], ["one", { options: ["a", "b"], correct: [3] }],
      ["one", { options: ["a"], correct: [1] }], ["many", { options: ["a", "b"], correct: [] }],
      ["number", {}], ["written", { answer: 4 }],
    ] as const) await expect(ask("teacherA1", kind, row), `${kind} ${JSON.stringify(row)}`).rejects.toThrow(/question_is_complete/);
  });
});

describe("preparing a quiz", () => {
  test("only those who lead the batch can make, fill or change one", async () => {
    for (const person of ["teacherA1b", "adminA2", "studentA1", "ownerB"]) {
      await expect(make(person), person).rejects.toThrow(/row-level security/);
      await expect(pick(person, [one]), person).rejects.toThrow(/not_allowed/);
      expect(await count(person, "update quizzes set name = 'Changed' where id = $1", [quiz]), person).toBe(0);
    }
    await expect(make("adminA1")).resolves.toBeDefined();
  });

  test("students see it once it is published, and its questions only after they start", async () => {
    const see = (person: string, table: string) => count(person, `select 1 from ${table} where ${table === "quizzes" ? "id" : "quiz_id"} = $1`, [quiz]);
    expect(await see("studentA1", "quizzes")).toBe(0);
    await expect(start("studentA1")).rejects.toThrow(/not_allowed/);
    await publish();
    expect(await see("studentA1", "quizzes")).toBe(1);
    expect(await see("studentA1c", "quizzes")).toBe(0);
    expect(await see("studentA1", "quiz_questions")).toBe(0);
    await start("studentA1");
    expect(await see("studentA1", "quiz_questions")).toBe(4);
    expect(await see("studentA1b", "quiz_questions")).toBe(0);
    expect(await see("studentA1", "quiz_keys")).toBe(0);
    expect(await see("teacherA1", "quiz_keys")).toBe(4);
  });

  test("a published quiz keeps its questions, and a started quiz its rules", async () => {
    await expect(run("teacherA1", "update quizzes set published_at = now() where id = $1", [await make("teacherA1")])).rejects.toThrow(/no_questions/);
    await publish();
    await expect(run("teacherA1", "select remove_quiz_question($1)", [await inQuiz(one)])).rejects.toThrow(/quiz_published/);
    await run("teacherA1", "update quizzes set minutes = 40 where id = $1", [quiz]);
    await start("studentA1");
    for (const change of ["minutes = 5", "wrong_marks = 0", "published_at = null", "closes_at = now() + interval '1 minute'"]) {
      await expect(run("teacherA1", `update quizzes set ${change} where id = $1`, [quiz]), change).rejects.toThrow(/quiz_started/);
    }
    await run("teacherA1", "update quizzes set closes_at = closes_at + interval '1 hour' where id = $1", [quiz]);
  });

  test("a later correction in the bank does not change the quiz", async () => {
    await publish();
    await run("teacherA1", "update questions set correct = '{1}' where id = $1", [one]);
    await start("studentA1");
    await save("studentA1", one, { chosen: [2] });
    expect(await total()).toBe(2);
    await run("teacherA1", "update questions set correct = '{2}' where id = $1", [one]);
  });
});

describe("answering", () => {
  beforeEach(async () => {
    await publish();
  });

  test("answers are marked as they are saved, and the student does not see how", async () => {
    await start("studentA1");
    await save("studentA1", one, { chosen: [1] });
    expect(await total()).toBe(-0.5);
    await save("studentA1", one, { chosen: [2] });
    await save("studentA1", many, { chosen: [3, 1, 1] });
    await save("studentA1", number, { number: 9.71 });
    expect(await total()).toBe(6);
    await save("studentA1", many, { chosen: [1] });
    await save("studentA1", number, {});
    expect(await total()).toBe(1.5);
    expect(await count("studentA1", "select 1 from attempt_answers where quiz_id = $1", [quiz])).toBe(2);
    expect(await count("studentA1", "select 1 from answer_marks")).toBe(0);
  });

  test("an answer must fit its question", async () => {
    await start("studentA1");
    for (const [question, answer] of [
      [one, { chosen: [1, 2] }], [one, { chosen: [4] }], [one, { chosen: [0] }], [one, { number: 2 }],
      [number, { chosen: [1] }], [number, { written: "ten" }], [written, { number: 1 }],
    ] as const) {
      await expect(save("studentA1", question, answer as never), JSON.stringify(answer)).rejects.toThrow(/wrong_kind_of_answer/);
    }
  });

  test("only a student of the batch can start, and only while it is open", async () => {
    for (const person of ["studentA1c", "teacherA1", "ownerB", "outsider"]) await expect(start(person), person).rejects.toThrow(/not_allowed/);
    await expect(save("studentA1", one, { chosen: [2] })).rejects.toThrow(/not_allowed/);
    await force("update quizzes set opens_at = now() + interval '5 minutes' where id = $1");
    await expect(start("studentA1")).rejects.toThrow(/not_open_yet/);
    await closeNow();
    await expect(start("studentA1")).rejects.toThrow(/time_over/);
  });

  test("the student's own time ends at the limit or when the quiz closes", async () => {
    await force("update quizzes set closes_at = now() + interval '10 minutes' where id = $1");
    await start("studentA1");
    const { rows } = await owner.query("select extract(epoch from ends_at - started_at)::int as seconds from attempts where quiz_id = $1", [quiz]);
    expect(rows[0].seconds).toBeLessThanOrEqual(600);
    await start("studentA1");
    expect(await count("studentA1", "select 1 from attempts where quiz_id = $1", [quiz])).toBe(1);
    await force("update attempts set ends_at = now() - interval '11 seconds' where quiz_id = $1");
    await expect(save("studentA1", one, { chosen: [2] })).rejects.toThrow(/time_over/);
  });

  test("nothing changes after handing in", async () => {
    await start("studentA1");
    await save("studentA1", one, { chosen: [2] });
    await finish("studentA1b");
    await finish("studentA1");
    await expect(save("studentA1", one, { chosen: [1] })).rejects.toThrow(/time_over/);
    expect(await total()).toBe(2);
  });

  test("answers and marks cannot be written by hand", async () => {
    await start("studentA1");
    for (const table of ["quiz_questions", "quiz_keys", "attempts", "attempt_answers", "answer_marks", "paper_results"]) {
      for (const person of ["studentA1", "teacherA1"]) {
        await expect(count(person, `delete from ${table}`), table).rejects.toThrow(/permission denied/);
        await expect(count(person, `update ${table} set batch_id = batch_id`), table).rejects.toThrow(/permission denied/);
      }
    }
  });
});

describe("results", () => {
  const seen = async (person: string) => ({
    keys: await count(person, "select 1 from quiz_keys where quiz_id = $1", [quiz]),
    marks: await count(person, "select 1 from answer_marks where quiz_id = $1", [quiz]),
  });

  test("come out when the quiz closes, only to those who took part", async () => {
    await publish();
    await start("studentA1");
    await save("studentA1", one, { chosen: [2] });
    await finish("studentA1");
    expect(await seen("studentA1")).toEqual({ keys: 0, marks: 0 });
    await closeNow();
    expect(await seen("studentA1")).toEqual({ keys: 4, marks: 1 });
    expect(await seen("studentA1b")).toEqual({ keys: 0, marks: 0 });
    for (const change of ["closes_at = now() + interval '1 hour'", "auto_release = false"]) {
      await expect(run("teacherA1", `update quizzes set ${change} where id = $1`, [quiz]), change).rejects.toThrow(/results_are_out/);
    }
  });

  test("wait for the teacher when that is chosen", async () => {
    await run("teacherA1", "update quizzes set auto_release = false where id = $1", [quiz]);
    await publish();
    await start("studentA1");
    await save("studentA1", written, { written: "My answer" });
    const { rows } = await owner.query("select id from attempt_answers where quiz_id = $1", [quiz]);
    const mark = (person: string, marks: number) => run(person, "select mark_written_answer($1, $2)", [rows[0].id, marks]);
    await expect(mark("teacherA1", 1)).rejects.toThrow(/still_writing/);
    await finish("studentA1");
    for (const person of ["studentA1", "teacherA1b", "ownerB"]) await expect(mark(person, 2), person).rejects.toThrow(/not_allowed/);
    await expect(mark("teacherA1", 2.5)).rejects.toThrow(/marks_too_high/);
    await mark("teacherA1", 1);
    await mark("teacherA1", 1.5);
    expect(await total()).toBe(1.5);
    await expect(release()).rejects.toThrow(/not_over_yet/);
    await closeNow();
    expect(await seen("studentA1")).toEqual({ keys: 0, marks: 0 });
    await release();
    expect(await seen("studentA1")).toEqual({ keys: 4, marks: 1 });
  });

  test("of an exam on paper are typed in, and seen by each student alone after release", async () => {
    const exam = await paper();
    const enter = (person: string, students: string[], marks: (number | null)[], id = exam) =>
      run(person, "select save_paper_marks($1, $2, $3)", [id, students.map((name) => member[name]), marks]);
    await publish(exam);
    await enter("teacherA1", ["studentA1", "studentA1b", "studentA1c"], [41.5, null, 30]);
    const results = (person: string) => count(person, "select 1 from paper_results where quiz_id = $1", [exam]);
    // The student of another batch is left out.
    expect(await results("teacherA1")).toBe(2);
    expect(await results("studentA1")).toBe(0);
    await expect(enter("teacherA1", ["studentA1"], [51])).rejects.toThrow(/marks_too_high/);
    for (const person of ["studentA1", "teacherA1b", "adminA2"]) await expect(enter(person, ["studentA1"], [50]), person).rejects.toThrow(/not_allowed/);
    await expect(run("teacherA1", "update quizzes set paper_marks = 40 where id = $1", [exam])).rejects.toThrow(/marks_given/);
    await release(exam);
    expect(await results("studentA1")).toBe(1);
    await enter("teacherA1", ["studentA1"], [42]);
    expect(await count("ownerA", "select 1 from audit_entries where entity_type = 'paper_result' and subject = 'studentA1'")).toBe(1);
    await expect(paper({ batch_id: otherBatch })).rejects.toThrow(/row-level security/);
    await expect(release(await paper({ opens_at: soon(60) }))).rejects.toThrow(/not_over_yet/);
  });
});

describe("a different set of questions for each student", () => {
  const draw = (size: number | null) => run("teacherA1", "update quizzes set draw = $2 where id = $1", [quiz, size]);

  test("needs enough questions with the same marks, and cannot change after a start", async () => {
    await draw(5);
    await expect(publish()).rejects.toThrow("too_few_questions");
    await draw(2);
    await run("teacherA1", "select set_question_marks($1, 3)", [await inQuiz(one)]);
    await expect(publish()).rejects.toThrow("marks_differ");
    await run("teacherA1", "select set_question_marks($1, 2)", [await inQuiz(one)]);
    await publish();
    await expect(draw(9)).rejects.toThrow("too_few_questions");
    await start("studentA1");
    await expect(draw(3)).rejects.toThrow("quiz_started");
  });

  test("a student sees and answers only the questions they got, and later only those answers", async () => {
    await draw(2);
    await publish();
    await start("studentA1");
    const seen = (await run("studentA1", "select id, question_id from quiz_questions where quiz_id = $1", [quiz])) as { id: string; question_id: string }[];
    expect(seen).toHaveLength(2);
    expect(await count("teacherA1", "select 1 from quiz_questions where quiz_id = $1", [quiz])).toBe(4);
    const answers: Record<string, object> = { [one]: { chosen: [2] }, [many]: { chosen: [1, 3] }, [number]: { number: 9.8 }, [written]: { written: "x" } };
    for (const question of [one, many, number, written]) {
      const mine = seen.some((row) => row.question_id === question);
      const saving = save("studentA1", question, answers[question]);
      if (mine) await saving;
      else await expect(saving).rejects.toThrow(/privilege/);
    }
    await closeNow();
    expect(await count("studentA1", "select 1 from quiz_keys where quiz_id = $1", [quiz])).toBe(2);
  });
});

describe("pictures", () => {
  const picture = (person: string, institute = instituteA) =>
    add(person, "question_pictures", { institute_id: institute, content: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200)]), created_by: person });

  test("staff add them, and a student sees one only from the start of their quiz", async () => {
    const id = await picture("teacherA1");
    for (const person of ["studentA1", "outsider", "ownerB"]) await expect(picture(person), person).rejects.toThrow(/row-level security/);
    const drawn = await ask("teacherA1", "written", { picture_id: id });
    await expect(ask("ownerB", "written", { institute_id: instituteB, picture_id: id })).rejects.toThrow();
    await pick("teacherA1", [drawn]);
    await publish();
    const sees = (person: string) => count(person, "select 1 from question_pictures where id = $1", [id]);
    expect(await sees("studentA1")).toBe(0);
    await start("studentA1");
    expect(await sees("studentA1")).toBe(1);
    expect(await sees("ownerB")).toBe(0);
    // Pictures in use stay, however old they are.
    const unused = await picture("teacherA1");
    await force("update question_pictures set created_at = now() - interval '3 days' where id = any ($1)", [[id, unused]]);
    await as(null, (db) => db.query("select clear_unused_pictures()"), true);
    expect(await count("teacherA1", "select 1 from question_pictures where id = any ($1)", [[id, unused]])).toBe(1);
  });
});

describe("questions drafted by the assistant", () => {
  const request = (person: string, limit = 5) =>
    run(person, "select request_questions($1, $2, $3, '{one}', 3, null, $4)", [instituteA, subject, topic, limit]);

  test("only staff ask, once at a time and within the limit, and only they see their drafts", async () => {
    await expect(request("teacherA1")).rejects.toThrow("ai_off");
    await run("ownerA", "insert into ai_settings (institute_id, is_on) values ($1, true)", [instituteA]);
    for (const person of ["studentA1", "ownerB", "outsider"]) await expect(request(person), person).rejects.toThrow(/privilege/);
    await expect(request("teacherA1", 0)).rejects.toThrow("ai_limit");
    await request("teacherA1");
    await expect(request("teacherA1")).rejects.toThrow("still_drafting");
    const { rows } = await as(null, (db) => db.query("select * from claim_question_requests(5)"), true);
    expect(rows).toMatchObject([{ attempts: 1, wanted: 3, kinds: ["one"], is_current: true }]);
    expect((await as(null, (db) => db.query("select * from claim_question_requests(5)"), true)).rows).toHaveLength(0);
    await as(null, (db) => db.query("select finish_question_request($1, '[]', null, null)", [rows[0].id]), true);
    expect(await count("teacherA1", "select 1 from question_requests where status = 'done'")).toBe(1);
    expect(await count("ownerA", "select 1 from question_requests")).toBe(0);
    await expect(request("teacherA1", 1)).rejects.toThrow("ai_limit");
    await expect(run("teacherA1", "update question_requests set drafts = '[]'")).rejects.toThrow(/permission denied/);
    await request("teacherA1");
    expect(await count("teacherA1", "select 1 from question_requests where closed_at is null")).toBe(1);
  });
});
