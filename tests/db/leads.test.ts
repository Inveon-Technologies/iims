/** Leads from Meta: the right branch, no doubles, and secrets that stay secret. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let code: string;

const run = (person: string | null, query: string, values: unknown[] = [], keep = false) =>
  people.as(person, async (db) => (await db.query(query, values)).rows, keep);
const receive = (events: unknown[], to = code) => run(null, "select receive_leads($1, $2)", [to, JSON.stringify(events)], true);
const form = (id: string, account = "11111") => ({ channel: "page", account, id });
const chat = (id: string, phone: string | null, text: string, values = {}) =>
  ({ channel: "whatsapp", account: "22222", id, phone, name: "Chat Person", text, message: text, ...values });
const enquiries = async () => (await people.owner.query("select name, phone, email, source, message, branch_id, next_call_on is not null as call from enquiries order by created_at")).rows;
const finish = async (lead: unknown, problem: string | null = null, retry: string | null = null) => {
  const [claimed] = await run(null, "select * from claim_leads(5)", [], true);
  await run(null, "select finish_lead($1, $2, $3, $4)", [claimed.id, JSON.stringify(lead), problem, retry], true);
  return claimed;
};

beforeAll(async () => {
  people = await createPeople();
  const { instituteA, branchA1, branchA2 } = people;
  await run("ownerA", "insert into lead_hooks (institute_id) values ($1)", [instituteA], true);
  code = (await run("ownerA", "select code from lead_hooks"))[0].code;
  await run("ownerA", "insert into lead_secrets (institute_id, sealed) values ($1, 'app secret')", [instituteA], true);
  const add = async (channel: string, id: string, branch: string) =>
    (await run("ownerA", "insert into lead_accounts (institute_id, branch_id, channel, external_id, name) values ($1, $2, $3, $4, 'Account') returning id",
      [instituteA, branch, channel, id], true))[0].id;
  const page = await add("page", "11111", branchA2);
  await add("whatsapp", "22222", branchA1);
  await run("ownerA", "insert into lead_tokens (account_id, institute_id, sealed) values ($1, $2, 'page token')", [page, instituteA], true);
}, 60_000);
afterAll(() => people?.close());

test("only the owner connects accounts, and nobody can read a saved secret", async () => {
  for (const person of ["adminA1", "teacherA1", "ownerB", null]) {
    expect(await people.count(person, "select 1 from lead_hooks")).toBe(0);
    // An admin sees which account sends leads to their branch.
    expect(await people.count(person, "select 1 from lead_accounts")).toBe(person === "adminA1" ? 1 : 0);
    await expect(run(person, "insert into lead_accounts (institute_id, branch_id, channel, external_id, name) values ($1, $2, 'page', '33333', 'Mine')",
      [people.instituteA, people.branchA1])).rejects.toThrow(/row-level security/);
  }
  for (const table of ["lead_secrets", "lead_tokens"]) {
    await expect(run("ownerA", `select sealed from ${table}`)).rejects.toThrow(/permission denied/);
  }
});

test("a filled-in form becomes one enquiry in the branch of its page", async () => {
  await receive([form("l1"), form("l1"), form("l2", "99999")]);
  await receive([form("l1")]);
  await receive([form("l3")], "wrong code");
  const claimed = await finish({ name: " Asha  Patil ", phone: "+91 98765 43210", email: "Asha@Example.com", message: "City: Pune", source: "instagram" });
  expect(claimed).toMatchObject({ external_id: "l1", page_id: "11111", sealed: "page token", attempts: 1 });
  expect(await enquiries()).toEqual([
    { name: "Asha Patil", phone: "+91 98765 43210", email: "asha@example.com", source: "instagram", message: "City: Pune", branch_id: people.branchA2, call: true },
  ]);
  expect(await run(null, "select * from claim_leads(5)")).toEqual([]);
  expect((await people.owner.query("select status, details from lead_events")).rows).toEqual([{ status: "added", details: {} }]);
});

test("a lead that cannot be added waits for a person of its branch", async () => {
  await receive([form("l4")]);
  await finish(null, "Facebook is busy.", new Date(Date.now() - 1000).toISOString());
  await finish({ name: "No Phone", email: "np@example.com", source: "facebook" });
  const failed = "select id, details ->> 'name' as name, problem from lead_events where status = 'failed'";
  const [event] = await run("adminA2", failed);
  expect(event).toMatchObject({ name: "No Phone", problem: "There was no phone number." });
  for (const person of ["adminA1", "teacherA1", "ownerB"]) expect(await run(person, failed)).toEqual([]);
  await run("adminA1", "select sort_lead($1, false)", [event.id], true);
  expect(await run("adminA2", failed)).toHaveLength(1);
  await run("adminA2", "select sort_lead($1, false)", [event.id], true);
  expect(await run("adminA2", failed)).toEqual([]);
  expect((await people.owner.query("select details from lead_events where id = $1", [event.id])).rows).toEqual([{ details: {} }]);
});

test("the first WhatsApp message of someone new becomes an enquiry, and later ones do not", async () => {
  await receive([chat("w1", "919000000001", "Do you teach Java?"), chat("w2", "919000000001", "Hello?")]);
  await receive([chat("w1", "919000000001", "Do you teach Java?")]);
  // Someone who already filled in the form on Facebook is the same person.
  await receive([chat("w3", "919876543210", "Hi")]);
  const added = (await enquiries()).slice(1);
  expect(added).toMatchObject([{ name: "Chat Person", phone: "919000000001", source: "whatsapp", message: "Do you teach Java?", branch_id: people.branchA1 }]);
  await receive([chat("w4", null, "Hidden number")]);
  expect((await enquiries()).length).toBe(2);
  expect(await run("adminA1", "select problem from lead_events where status = 'failed'")).toHaveLength(1);
});

test("a student who writes is no enquiry, and STOP ends the offers", async () => {
  const { rows: [course] } = await people.owner.query("insert into courses (institute_id, name) values ($1, 'Java') returning id", [people.instituteA]);
  await people.owner.query(
    `insert into admissions (institute_id, branch_id, course_id, name, phone, guardian_phone, admitted_on, number, admission_no)
     values ($1, $2, $3, 'Student', '9111111111', '+91 92222 22222', '2026-01-01', 0, '')`, [people.instituteA, people.branchA1, course.id]);
  await receive([chat("w5", "919111111111", "Is there class today?"), chat("w6", "919222222222", "Is there class today?")]);
  expect((await enquiries()).length).toBe(2);
  await people.owner.query("update enquiries set offers_ok = true");
  await receive([chat("w7", "919000000001", " Stop. ")]);
  expect((await people.owner.query("select phone from enquiries where offers_ok")).rows).toEqual([{ phone: "+91 98765 43210" }]);
});
