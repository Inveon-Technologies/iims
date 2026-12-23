/** Sends times as a machine on the wall would, and tries to misuse machines and numbers. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { addClasses, createPeople } from "./people";

type Row = Record<string, unknown>;
let p: Awaited<ReturnType<typeof createPeople>>;
let member: Record<string, string>;
let batch: string;
const SERIAL = "CGKK2147001";

const run = (who: string | null, query: string, values: unknown[] = []) =>
  p.as(who, async (db) => (await db.query<Row>(query, values)).rows, true);
const own = async (query: string, values: unknown[] = []) => (await p.owner.query<Row>(query, values)).rows;
/** The clock of the machine, some minutes from now. */
const at = async (minutes = 0) =>
  (await own("select to_char((now() + make_interval(mins => $1)) at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS') as t", [minutes]))[0].t as string;
const send = async (number: string, minutes = 0, serial = SERIAL) => {
  const [row] = await run(null, "select receive_punches($1, $2) as ok", [serial, JSON.stringify([{ number, at: await at(minutes) }])]);
  return row.ok;
};
const give = (who: string, person: string, number: string | null) => run(who, "select set_machine_number($1, $2)", [member[person], number]);
const results = async () => (await own("select result from machine_punches order by punched_at")).map((row) => row.result);
const openClass = async () => {
  const id = randomUUID();
  await run("teacherA1", "insert into class_sessions (id, institute_id, branch_id, batch_id, held_on, opened_by) values ($1, $2, $3, $4, '2020-01-01', 'x')", [id, p.instituteA, p.branchA1, batch]);
  return id;
};
const addMachine = (who: string, serial: string, branch = p.branchA1, institute = p.instituteA) =>
  run(who, "insert into machines (institute_id, branch_id, name, serial) values ($1, $2, 'Front door', $3)", [institute, branch, serial]);

beforeAll(async () => {
  p = await createPeople();
  ({ member, batch } = await addClasses(p));
}, 60_000);
afterAll(() => p?.close());
beforeEach(async () => {
  await own("truncate machines, machine_numbers, machine_punches, staff_punches, class_sessions, attendance cascade");
  await addMachine("adminA1", SERIAL);
  await own("update machines set created_at = now() - interval '1 day'");
});

test("a person's times become a start and a finish that wait for approval", async () => {
  await give("adminA1", "teacherA1", "007");
  // Kept inside one day, whatever the hour of the test.
  await own("update institutes set timezone = 'Asia/Kolkata'");
  await send("7", -1);
  await send("00007", 0);
  const punches = await own("select kind, method, status, name, flags from staff_punches order by punched_at");
  expect(punches).toEqual([{ kind: "in", method: "machine", status: "waiting", name: "teacherA1", flags: [] }]);
  expect(await results()).toEqual(["recorded", "repeat"]);
  await send("7", 4);
  const kinds = (await own("select kind, day from staff_punches order by punched_at")) as { kind: string; day: Date }[];
  if (String(kinds[0].day) === String(kinds[1].day)) expect(kinds.map((row) => row.kind)).toEqual(["in", "out"]);
  await run("adminA1", "update staff_punches set status = 'approved'");
  expect(await own("select 1 from staff_punches where status = 'approved'")).toHaveLength(2);
});

test("a batch that is sent again counts once", async () => {
  await give("adminA1", "teacherA1", "7");
  const body = JSON.stringify([{ number: "7", at: await at(-1) }]);
  for (let i = 0; i < 3; i++) await run(null, "select receive_punches($1, $2)", [SERIAL.toLowerCase(), body]);
  expect(await own("select 1 from machine_punches")).toHaveLength(1);
  expect(await own("select 1 from staff_punches")).toHaveLength(1);
});

test("a student is marked in the open class, also when they came before it was opened", async () => {
  await give("adminA1", "studentA1", "11");
  await give("adminA1", "studentA1b", "12");
  await send("11", -3);
  expect(await results()).toEqual(["no_class"]);
  const session = await openClass();
  await send("12", 0);
  // The third student is in another batch.
  await give("adminA1", "studentA1c", "13");
  await send("13", 0);
  const marked = await own("select name, method, status, now() - marked_at > interval '2 minutes' as early from attendance order by name");
  expect(marked).toEqual([
    { name: "studentA1", method: "machine", status: "waiting", early: true },
    { name: "studentA1b", method: "machine", status: "waiting", early: false },
  ]);
  await run("teacherA1", "update attendance set status = 'present' where session_id = $1", [session]);
  await run("teacherA1", "update class_sessions set closed_at = now() where id = $1", [session]);
  await send("11", 1);
  expect((await results()).at(-1)).toBe("no_class");
});

test("times wait until someone says whose number it is", async () => {
  await send("21", -1);
  expect(await results()).toEqual(["unknown"]);
  await give("ownerA", "teacherA1", "21");
  expect(await results()).toEqual(["recorded"]);
  expect(await own("select name from staff_punches")).toEqual([{ name: "teacherA1" }]);
});

test("a wrong clock and an old memory change nothing", async () => {
  await give("adminA1", "teacherA1", "7");
  await send("7", 30);
  expect(await results()).toEqual(["clock"]);
  await send("7", -3 * 24 * 60);
  expect(await results()).toEqual(["clock"]);
  expect(await own("select 1 from staff_punches")).toHaveLength(0);
});

test("only added machines are heard, and a machine speaks for its own branch", async () => {
  expect(await send("7", 0, "OTHER12345")).toBe(false);
  expect((await run(null, "select machine_seen('OTHER12345') as ok"))[0].ok).toBe(false);
  await run("adminA1", "update machines set is_active = false");
  expect(await send("7", 0)).toBe(false);
  await addMachine("adminA2", "SECOND12345", p.branchA2);
  await give("adminA1", "teacherA1", "7");
  await give("adminA2", "studentA2", "7");
  await send("7", 0, "SECOND12345");
  expect(await own("select 1 from staff_punches")).toHaveLength(0);
  await expect(addMachine("ownerB", SERIAL, p.branchB1, p.instituteB)).rejects.toThrow("machines_serial_key");
});

test("nobody gives themselves a time in the name of a machine", async () => {
  const session = await openClass();
  await expect(run("studentA1",
    `insert into attendance (institute_id, branch_id, batch_id, session_id, membership_id, method, status, name, flags)
     values ($1, $2, $3, $4, $5, 'machine', 'present', 'x', '{}')`, [p.instituteA, p.branchA1, batch, session, member.studentA1])).rejects.toThrow("row-level security");
  await expect(run("teacherA1",
    `insert into staff_punches (institute_id, branch_id, membership_id, kind, method, status, punched_at, day, name, flags)
     values ($1, $2, $3, 'in', 'machine', 'approved', now() - interval '5 hours', '2020-01-01', 'x', '{}')`, [p.instituteA, p.branchA1, member.teacherA1])).rejects.toThrow("row-level security");
});

test("only managers of the branch add machines and numbers", async () => {
  for (const who of ["teacherA1", "studentA1", "adminA2", "ownerB"]) {
    await expect(addMachine(who, "NEW12345"), who).rejects.toThrow("row-level security");
    await expect(give(who, "teacherA1", "9"), who).rejects.toThrow("insufficient_privilege");
  }
  await give("adminA1", "teacherA1", "9");
  await expect(give("adminA1", "studentA1", "09")).rejects.toThrow("machine_numbers_number_key");
  await send("9");
  for (const table of ["machines", "machine_numbers", "machine_punches"]) {
    expect(await p.count("adminA1", `select * from ${table}`), table).toBe(1);
    for (const who of [null, "teacherA1", "studentA1", "adminA2", "ownerB"]) expect(await p.count(who, `select * from ${table}`), `${who} ${table}`).toBe(0);
  }
  await give("adminA1", "teacherA1", null);
  expect(await own("select 1 from machine_numbers")).toHaveLength(0);
});
