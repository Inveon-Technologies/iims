/** Tries to reach enquiries and admissions that belong to someone else, and tests the public form. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createPeople, hash } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let { as, count, owner } = {} as typeof people;
let { instituteA, branchA1, branchA2, instituteB, branchB1 } = {} as typeof people;
let course: string, otherCourse: string, courseB: string, batch: string, enquiry: string, form: string;

const tables = ["enquiry_forms", "enquiries", "enquiry_calls", "enquiry_call_log", "admissions"];

const insert = (person: string, table: string, row: Record<string, unknown>, keep = false) =>
  as(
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

const inA1 = () => ({ institute_id: instituteA, branch_id: branchA1 });
const newEnquiry = () => ({ ...inA1(), name: "Kiran", phone: "98765 43210", source: "walk_in" });
const newAdmission = (values = {}) => ({
  ...inA1(), course_id: course, name: "Kiran", phone: "9876543210", admitted_on: "2027-01-04",
  number: 0, admission_no: "", ...values,
});
const submit = (code: string, name = "Visitor", phone = "+91 91234 56789", courseId: string | null = null, keep = true) =>
  as(null, (db) => db.query("select submit_enquiry($1, $2, $3, null, $4, null, true, false)", [code, name, phone, courseId]), keep);

beforeAll(async () => {
  people = await createPeople();
  ({ as, count, owner } = people);
  ({ instituteA, branchA1, branchA2, instituteB, branchB1 } = people);
  course = await insert("ownerA", "courses", { institute_id: instituteA, name: "Python" }, true);
  otherCourse = await insert("ownerA", "courses", { institute_id: instituteA, name: "Design" }, true);
  courseB = await insert("ownerB", "courses", { institute_id: instituteB, name: "Maths" }, true);
  batch = await insert("adminA1", "batches", {
    ...inA1(), course_id: course, name: "Morning", created_by: "adminA1",
    starts_on: "2027-01-04", weekdays: [1], starts_at: "09:00", ends_at: "10:00",
  }, true);
  form = await insert("adminA1", "enquiry_forms", { ...inA1(), name: "Website", code: "websiteform" }, true);
  enquiry = await insert("adminA1", "enquiries", newEnquiry(), true);
  await insert("adminA1", "enquiry_calls", { ...inA1(), enquiry_id: enquiry, outcome: "interested", called_by: "adminA1" }, true);
  await insert("adminA1", "admissions", newAdmission({ enquiry_id: enquiry }), true);
}, 60_000);

afterAll(() => people?.close());

describe("staff", () => {
  test.each(tables)("%s is seen only by the owner and that branch's admin", async (table) => {
    for (const person of ["ownerA", "adminA1"]) expect(await count(person, `select * from ${table}`)).toBeGreaterThan(0);
    for (const person of [null, "outsider", "adminA2", "teacherA1", "studentA1", "ownerB"]) {
      expect(await count(person, `select * from ${table}`), String(person)).toBe(0);
    }
  });

  test("nobody else can add or change these records", async () => {
    for (const person of ["adminA2", "teacherA1", "studentA1", "ownerB"]) {
      await expect(insert(person, "enquiries", newEnquiry())).rejects.toThrow(/row-level security/);
      await expect(insert(person, "admissions", newAdmission())).rejects.toThrow(/row-level security/);
      await expect(insert(person, "enquiry_forms", { ...inA1(), name: "Fake", code: "fakefake" })).rejects.toThrow(/row-level security/);
      for (const table of ["enquiries", "admissions", "enquiry_forms"]) {
        expect(await count(person, `update ${table} set name = 'Changed'`)).toBe(0);
      }
    }
  });

  test("records cannot point at another branch, course or customer", async () => {
    await expect(insert("ownerA", "enquiries", { ...newEnquiry(), course_id: courseB })).rejects.toThrow(/foreign key/);
    await expect(insert("ownerA", "enquiries", { ...newEnquiry(), branch_id: branchB1 })).rejects.toThrow(/foreign key/);
    await expect(insert("ownerA", "admissions", newAdmission({ branch_id: branchA2, enquiry_id: enquiry }))).rejects.toThrow(/foreign key|unique/);
    await expect(insert("adminA1", "admissions", newAdmission({ course_id: otherCourse, batch_id: batch }))).rejects.toThrow(/admissions_batch_fkey/);
    await expect(insert("adminA1", "enquiry_calls", { ...inA1(), enquiry_id: enquiry, outcome: "interested", called_by: "ownerA" })).rejects.toThrow(/row-level security/);
  });

  test("one enquiry becomes one admission, and nothing can be deleted", async () => {
    await expect(insert("adminA1", "admissions", newAdmission({ enquiry_id: enquiry }))).rejects.toThrow(/admissions_enquiry_id_key/);
    for (const table of ["enquiry_forms", "enquiries", "enquiry_calls", "admissions"]) {
      await expect(count("ownerA", `delete from ${table}`)).rejects.toThrow(/permission denied/);
    }
    await expect(count("ownerA", "update admissions set number = 9")).rejects.toThrow(/permission denied/);
  });

  test("each branch numbers its own admissions, even when two arrive together", async () => {
    await Promise.all(Array.from({ length: 5 }, (_, index) => insert("adminA1", "admissions", newAdmission({ name: `Same ${index}` }), true)));
    await insert("adminA2", "admissions", newAdmission({ branch_id: branchA2 }), true);
    const { rows } = await owner.query("select admission_no from admissions order by admission_no");
    expect(rows.map((row) => row.admission_no)).toEqual(["A1-0001", "A1-0002", "A1-0003", "A1-0004", "A1-0005", "A1-0006", "A2-0001"]);
  });

  test("changes are recorded with the name", async () => {
    const { rows } = await as("adminA1", (db) =>
      db.query("select entity_type, subject from audit_entries where entity_id = $1 or changes ->> 'enquiry_id' = $1::text order by id", [enquiry]),
    );
    expect(rows).toEqual([
      { entity_type: "enquiry", subject: "Kiran" },
      { entity_type: "enquiry_call", subject: "Kiran" },
      { entity_type: "admission", subject: "Kiran" },
    ]);
  });
});

describe("joining after admission", () => {
  test("connects every admission with that email in the branch, and fills the batch", async () => {
    const email = "newstudent@example.com";
    await insert("adminA1", "admissions", newAdmission({ email, batch_id: batch }), true);
    await insert("adminA1", "admissions", newAdmission({ email, course_id: otherCourse }), true);
    await insert("adminA2", "admissions", newAdmission({ email, branch_id: branchA2 }), true);
    await people.addUser("newstudent");
    await people.join("adminA1", "newstudent", "student", instituteA, branchA1);

    expect(await count("newstudent", "select * from admissions")).toBe(2);
    expect(await count("newstudent", "select * from batches")).toBe(1);
    expect(await count("studentA1", "select * from admissions")).toBe(0);
  });

  test("a teacher's invitation connects nothing", async () => {
    await insert("adminA1", "admissions", newAdmission({ email: "newteacher@example.com", batch_id: batch }), true);
    await people.addUser("newteacher");
    await people.join("adminA1", "newteacher", "teacher", instituteA, branchA1);
    expect(await count("newteacher", "select * from admissions")).toBe(0);
    expect(await count("newteacher", "select * from batches")).toBe(0);
  });

  test("an invitation still works only once", async () => {
    await people.addUser("again");
    const token = randomUUID();
    await as("adminA1", (db) => people.invite(db, "adminA1", "again", "student", instituteA, branchA1, token), true);
    await people.accept("again", token);
    await expect(as("again", (db) => db.query("select accept_invitation($1)", [hash(token)]))).rejects.toThrow(/invitation_not_open/);
  });
});

describe("the public form", () => {
  const found = async (code: string) => (await as(null, (db) => db.query("select * from get_enquiry_form($1)", [code]))).rows;

  test("shows only names, and only this customer's open courses", async () => {
    const [shown] = await found("websiteform");
    expect(shown).toMatchObject({ institute_name: "Institute a", branch_name: "Branch A1", course_name: null });
    expect(shown.courses).toEqual([{ id: otherCourse, name: "Design" }, { id: course, name: "Python" }]);
    expect(await found("nosuchform")).toEqual([]);
  });

  test("adds an enquiry to the right branch, once", async () => {
    await submit("websiteform", "Visitor", "+91 91234 56789", course);
    await submit("websiteform", "visitor ", "09123456789", course);
    const { rows } = await as("adminA1", (db) =>
      db.query("select branch_id, course_id, source, status, next_call_on is not null as to_call from enquiries where form_id = $1", [form]),
    );
    expect(rows).toEqual([{ branch_id: branchA1, course_id: course, source: "qr_code", status: "open", to_call: true }]);
  });

  test("refuses another customer's course, a closed form and a closed branch", async () => {
    await expect(submit("websiteform", "Other", "9000000000", courseB)).rejects.toThrow(/course_not_open/);
    await expect(submit("nosuchform")).rejects.toThrow(/form_not_open/);
    for (const change of [
      `update enquiry_forms set is_active = false where id = '${form}'`,
      `update branches set is_active = false where id = '${branchA1}'`,
    ]) {
      await as("ownerA", async (db) => {
        await db.query(change);
        await db.query("select set_config('app.user_id', '', true)");
        expect((await db.query("select * from get_enquiry_form('websiteform')")).rowCount).toBe(0);
        await expect(db.query("select submit_enquiry('websiteform', 'Late', '9000000001', null, null, null, false, false)")).rejects.toThrow(/form_not_open/);
      });
    }
  });

  test("stops when a script floods it", async () => {
    await owner.query(
      `insert into enquiries (institute_id, branch_id, form_id, name, phone, source)
       select $1, $2, $3, 'Flood', '900000' || g, 'online_form' from generate_series(1000, 1300) g`,
      [instituteA, branchA1, form],
    );
    await expect(submit("websiteform", "One more", "9111111111")).rejects.toThrow(/form_too_busy/);
  });
});
