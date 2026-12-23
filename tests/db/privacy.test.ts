/** The limit on devices, and what waits for the consent of a parent. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { addClasses, createPeople, hash } from "./people";

type Row = Record<string, unknown>;
let p: Awaited<ReturnType<typeof createPeople>>;
let course: unknown;
const run = <T extends object = Row>(who: string | null, query: string, values: unknown[] = []) =>
  p.as(who, async (db) => (await db.query<T>(query, values)).rows, true);
const own = async (query: string, values: unknown[] = []) => (await p.owner.query<Row>(query, values)).rows;
const signIn = (who: string, id: string, minute: number) =>
  own(`insert into auth.session (id, token, user_id, expires_at, created_at) values ($1, $1, $2, now() + interval '1 day', now() - make_interval(mins => $3::int))`, [id, who, 60 - minute]);
const devices = async (who: string) => (await own("select id from auth.session where user_id = $1 order by created_at", [who])).map(({ id }) => id);

beforeAll(async () => {
  p = await createPeople();
  const { batch } = await addClasses(p);
  [{ course_id: course }] = await own("select course_id from batches where id = $1", [batch]);
}, 60_000);
afterAll(() => p?.close());

test("a student stays signed in on the newest devices only, and staff are not limited", async () => {
  await expect(run("ownerA", "update institutes set student_devices = 11 where id = $1", [p.instituteA])).rejects.toThrow(/student_devices/);
  await run("ownerA", "update institutes set student_devices = 2 where id = $1", [p.instituteA]);
  await run("studentA1", "update institutes set student_devices = null");
  for (const who of ["studentA1", "teacherA1", "outsider"]) for (const turn of [1, 2, 3, 4]) await signIn(who, `${who}${turn}`, turn);
  expect(await devices("studentA1")).toEqual(["studentA13", "studentA14"]);
  expect(await devices("teacherA1")).toHaveLength(4);
  expect(await devices("outsider")).toHaveLength(4);
});

test("a student under 18 is invited only after a parent agreed", async () => {
  const admit = async (email: string, birth: string) =>
    (await run("adminA1", `insert into admissions (institute_id, branch_id, course_id, name, phone, email, admitted_on, birth_date)
      values ($1, $2, $3, 'Asha', '9876543210', $4, '2026-01-04', $5) returning id`, [p.instituteA, p.branchA1, course, email, birth]))[0].id;
  const invite = (email: string) =>
    run("adminA1", `insert into invitations (institute_id, branch_id, email, role, token_hash, invited_by, expires_at)
      values ($1, $2, $3, 'student', $4, 'adminA1', now() + interval '7 days')`, [p.instituteA, p.branchA1, email, hash(email)]);
  const years = async (age: number) => (await own("select ((now() at time zone 'Asia/Kolkata')::date - make_interval(years => $1::int))::date::text as day", [age]))[0].day as string;
  const child = await admit("child@example.com", await years(15));
  await admit("adult@example.com", await years(18));
  await invite("adult@example.com");
  await expect(invite("child@example.com")).rejects.toThrow(/needs_consent/);
  const missing = () => p.count("adminA1", "select * from admissions where app_private.needs_consent(admissions)");
  expect(await missing()).toBe(1);
  await expect(run("adminA1", "update admissions set consent_by = 'Ravi' where id = $1", [child])).rejects.toThrow(/consent_whole/);
  await run("adminA1", "update admissions set consent_by = 'Ravi', consent_how = 'Signed form', consent_on = '2026-01-04' where id = $1", [child]);
  expect(await missing()).toBe(0);
  await invite("child@example.com");
});

test("the app cannot read the secrets of the second step", async () => {
  await expect(run("ownerA", "select * from auth.two_factor")).rejects.toThrow(/permission denied/);
});
