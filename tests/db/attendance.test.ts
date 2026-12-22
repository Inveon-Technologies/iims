/** Tries to cheat with attendance and staff times, and to see other people's photos. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let batch: string, session: string, selfie: string;
const member: Record<string, string> = {};

const insert = (person: string, table: string, row: Record<string, unknown>, keep = false) =>
  people.as(
    person,
    async (db) => {
      const full: Record<string, unknown> = { id: randomUUID(), ...row };
      const names = Object.keys(full);
      await db.query(
        `insert into ${table} (${names}) values (${names.map((_, index) => `$${index + 1}`)})`,
        Object.values(full),
      );
      return full.id as string;
    },
    keep,
  );
const inA1 = () => ({ institute_id: people.instituteA, branch_id: people.branchA1 });
const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200)]);
// The branch stands at 18.52, 73.85. One hundredth of a degree north is about 1.1 km away.
const here = { latitude: 18.5201, longitude: 73.85, accuracy_m: 20 };
const mark = (who: string, values = {}) => ({
  ...inA1(), batch_id: batch, session_id: session, membership_id: member[who], method: "selfie", status: "present",
  name: "Fake", flags: "{}", ...here, ...values,
});
const punch = (who: string, values = {}) => ({
  ...inA1(), membership_id: member[who], kind: "in", method: "selfie", status: "approved", day: "2020-01-01",
  name: "Fake", flags: "{}", ...here, ...values,
});
const decide = (person: string, table: string, status: string, who: string, keep = false) =>
  people.as(person, async (db) => (await db.query(`update ${table} set status = $1 where membership_id = $2`, [status, member[who]])).rowCount, keep);

beforeAll(async () => {
  people = await createPeople();
  const { owner, instituteA, branchA1 } = people;
  await people.addUser("friendA1");
  await people.addUser("teacher2A1");
  await people.join("adminA1", "friendA1", "student", instituteA, branchA1);
  await people.join("adminA1", "teacher2A1", "teacher", instituteA, branchA1);
  for (const row of (await owner.query("select id, user_id from memberships")).rows) member[row.user_id] = row.id;
  await owner.query("update branches set latitude = 18.52, longitude = 73.85 where id = $1", [branchA1]);
  const course = await insert("ownerA", "courses", { institute_id: instituteA, name: "Python" }, true);
  batch = await insert("adminA1", "batches", {
    ...inA1(), course_id: course, name: "Morning", created_by: "adminA1",
    starts_on: "2026-01-04", weekdays: [1], starts_at: "00:00", ends_at: "23:59",
  }, true);
  for (const who of ["teacherA1", "studentA1", "friendA1"]) {
    await insert("adminA1", "batch_members", { ...inA1(), batch_id: batch, membership_id: member[who] }, true);
  }
  session = await insert("teacherA1", "class_sessions", { ...inA1(), batch_id: batch, held_on: "2020-01-01", opened_by: "x" }, true);
  selfie = await insert("studentA1", "selfies", { ...inA1(), membership_id: member.studentA1, image: photo }, true);
  await insert("studentA1", "attendance", mark("studentA1", { selfie_id: selfie }), true);
  await insert("teacherA1", "staff_punches", punch("teacherA1"), true);
}, 60_000);

afterAll(() => people?.close());

test("the database sets the day, the name and the status, whatever the app sends", async () => {
  const { rows } = await people.owner.query("select status, name, distance_m, decided_by, flags from attendance");
  expect(rows[0]).toMatchObject({ status: "waiting", name: "studentA1", distance_m: 11, decided_by: null });
  const opened = await people.owner.query("select held_on > current_date - 2 as recent, opened_by from class_sessions");
  expect(opened.rows[0]).toEqual({ recent: true, opened_by: "teacherA1" });
  const times = await people.owner.query("select status, name, day > current_date - 2 as recent from staff_punches");
  expect(times.rows[0]).toEqual({ status: "waiting", name: "teacherA1", recent: true });
});

test("only the person, the class's teachers and the managers see attendance and photos", async () => {
  for (const table of ["attendance", "selfies"]) {
    for (const person of ["ownerA", "adminA1", "teacherA1", "studentA1"]) {
      expect(await people.count(person, `select * from ${table}`), `${person} ${table}`).toBe(1);
    }
    for (const person of [null, "outsider", "adminA2", "teacher2A1", "friendA1", "studentA2", "ownerB"]) {
      expect(await people.count(person, `select * from ${table}`), `${person} ${table}`).toBe(0);
    }
  }
  for (const person of ["ownerA", "adminA1", "teacherA1"]) expect(await people.count(person, "select * from staff_punches")).toBe(1);
  for (const person of ["teacher2A1", "studentA1", "adminA2", "ownerB"]) {
    expect(await people.count(person, "select * from staff_punches"), person).toBe(0);
  }
});

test("a student cannot mark a friend, mark twice, or approve themselves", async () => {
  await expect(insert("studentA1", "attendance", mark("friendA1"))).rejects.toThrow(/row-level security/);
  await expect(insert("studentA1", "selfies", { ...inA1(), membership_id: member.friendA1, image: photo })).rejects.toThrow(/row-level security/);
  await expect(insert("studentA1", "attendance", mark("studentA1"))).rejects.toThrow(/attendance_once/);
  await expect(insert("friendA1", "attendance", mark("friendA1", { method: "manual" }))).rejects.toThrow(/row-level security/);
  expect(await decide("studentA1", "attendance", "present", "studentA1")).toBe(0);
  expect(await decide("teacher2A1", "attendance", "present", "studentA1")).toBe(0);
  await expect(insert("studentA2", "attendance", mark("studentA2"))).rejects.toThrow(/not_in_batch|foreign key/);
  await expect(people.count("studentA1", "update attendance set flags = '{}'")).rejects.toThrow(/permission denied/);
  await expect(insert("studentA1", "class_sessions", { ...inA1(), batch_id: batch, held_on: "2026-01-01", opened_by: "x" })).rejects.toThrow(/row-level security|class_sessions/);
});

test("unusual marks are flagged", async () => {
  const flags = (values: object) =>
    people.as("friendA1", async (db) => {
      const row = { id: randomUUID(), ...mark("friendA1", values) };
      const names = Object.keys(row);
      const result = await db.query(
        `insert into attendance (${names}) values (${names.map((_, index) => `$${index + 1}`)}) returning flags`, Object.values(row),
      );
      return (result.rows[0].flags as string[]).filter((flag) => flag !== "late");
    });
  expect(await flags({})).toEqual([]);
  expect(await flags({ latitude: 18.53 })).toEqual(["far"]);
  // Claiming a very inaccurate location does not hide the distance.
  expect(await flags({ latitude: 18.53, accuracy_m: 999999 })).toEqual(["far"]);
  expect(await flags({ latitude: null, longitude: null, accuracy_m: null })).toEqual(["no_location"]);
  await insert("friendA1", "member_phones", { ...inA1(), membership_id: member.friendA1, name: "x", credential_id: "abc", public_key: photo }, true);
  expect(await flags({ method: "fingerprint" })).toEqual(["new_phone"]);
});

test("a person has one phone, and only a manager can forget it", async () => {
  const phone = { ...inA1(), membership_id: member.friendA1, name: "x", credential_id: "second", public_key: photo };
  await expect(insert("friendA1", "member_phones", phone)).rejects.toThrow(/member_phones_one_idx/);
  await expect(insert("studentA1", "member_phones", phone)).rejects.toThrow(/row-level security/);
  await expect(people.count("friendA1", "update member_phones set is_active = false")).rejects.toThrow(/row-level security/);
  expect(await people.count("studentA1", "update member_phones set counter = 5")).toBe(0);
  expect(await people.count("friendA1", "update member_phones set counter = 5")).toBe(1);
  expect(await people.count("adminA1", "update member_phones set is_active = false")).toBe(1);
});

test("a class finishes only when everyone is decided, and the rest are absent", async () => {
  const finish = (keep = false) => people.as("teacherA1", (db) => db.query("update class_sessions set closed_at = now()"), keep);
  await expect(finish()).rejects.toThrow(/students_waiting/);
  expect(await decide("teacherA1", "attendance", "present", "studentA1", true)).toBe(1);
  await finish(true);
  const { rows } = await people.owner.query("select name, status, method, decided_by from attendance order by name");
  expect(rows).toEqual([
    { name: "friendA1", status: "absent", method: "manual", decided_by: "teacherA1" },
    { name: "studentA1", status: "present", method: "selfie", decided_by: "teacherA1" },
  ]);
  await expect(finish()).rejects.toThrow(/class_closed/);
  await people.owner.query("begin; set local session_replication_role = replica; delete from attendance where name = 'friendA1'; commit");
  await expect(insert("friendA1", "attendance", mark("friendA1"))).rejects.toThrow(/class_closed/);
  // A later correction is on record.
  await decide("teacherA1", "attendance", "absent", "studentA1", true);
  const log = await people.owner.query("select subject, actor_user_id from audit_log where entity_type = 'attendance'");
  expect(log.rows).toEqual([{ subject: "studentA1", actor_user_id: "teacherA1" }]);
});

test("staff times alternate, and nobody writes or approves their own", async () => {
  await expect(insert("teacherA1", "staff_punches", punch("teacherA1"))).rejects.toThrow(/already_punched/);
  await insert("teacherA1", "staff_punches", punch("teacherA1", { kind: "out" }));
  await expect(insert("teacher2A1", "staff_punches", punch("teacherA1", { kind: "out" }))).rejects.toThrow(/row-level security/);
  await expect(insert("studentA1", "staff_punches", punch("studentA1"))).rejects.toThrow(/not_staff/);
  expect(await decide("teacherA1", "staff_punches", "approved", "teacherA1")).toBe(0);
  await insert("adminA1", "staff_punches", punch("adminA1"), true);
  expect(await decide("adminA1", "staff_punches", "approved", "adminA1")).toBe(0);
  const byHand = (who: string) => punch(who, { method: "manual", punched_at: new Date(Date.now() - 3600_000) });
  await expect(insert("adminA1", "staff_punches", byHand("adminA1"))).rejects.toThrow(/row-level security/);
  await expect(insert("adminA2", "staff_punches", byHand("teacherA1"))).rejects.toThrow(/row-level security/);
  await insert("adminA1", "staff_punches", byHand("teacherA1"));
  await expect(
    insert("adminA1", "staff_punches", punch("teacherA1", { method: "manual", punched_at: new Date(Date.now() + 3600_000) })),
  ).rejects.toThrow(/time_not_allowed/);
  expect(await decide("ownerA", "staff_punches", "approved", "adminA1")).toBe(1);
});

test("photos older than 30 days go, and the attendance stays", async () => {
  await people.owner.query("update selfies set created_at = now() - interval '31 days'");
  await people.as("teacherA1", (db) => db.query("select clear_old_selfies()"), true);
  expect((await people.owner.query("select 1 from selfies")).rowCount).toBe(0);
  const { rows } = await people.owner.query("select selfie_id, decided_by from attendance where name = 'studentA1'");
  expect(rows).toEqual([{ selfie_id: null, decided_by: "teacherA1" }]);
});
