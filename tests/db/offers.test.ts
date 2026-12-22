/** Offers reach only people who agreed, and stop when they say so. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPeople } from "./people";

let people: Awaited<ReturnType<typeof createPeople>>;
let offer: string, yes: string, no: string, elsewhere: string;

const insert = (person: string, table: string, row: Record<string, unknown>, keep = false) =>
  people.as(person, async (db) => {
    const full: Record<string, unknown> = { id: randomUUID(), institute_id: people.instituteA, ...row };
    const names = Object.keys(full);
    await db.query(`insert into ${table} (${names}) values (${names.map((_, index) => `$${index + 1}`)})`, Object.values(full));
    return full.id as string;
  }, keep);
const newOffer = (values = {}) => ({ name: "Early bird 10%", starts_on: "2020-01-01", ends_on: "2999-01-01", ...values });
const enquiry = (branch: string, name: string, offers_ok: boolean, phone = "9876543210") =>
  insert("ownerA", "enquiries", { branch_id: branch, name, phone, email: `${name}@example.com`.toLowerCase(), source: "phone", offers_ok }, true);
const send = async (person: string, offerId: string, ids: string[], keep = false) =>
  people.as(person, async (db) => (await db.query("select send_offer($1, $2) as sent", [offerId, ids])).rows[0].sent, keep);

beforeAll(async () => {
  people = await createPeople();
  offer = await insert("ownerA", "offers", newOffer(), true);
  yes = await enquiry(people.branchA1, "Yes", true);
  no = await enquiry(people.branchA1, "No", false, "9876543211");
  elsewhere = await enquiry(people.branchA2, "Elsewhere", true, "9876543212");
}, 60_000);
afterAll(() => people?.close());

test("the owner makes offers for every branch, an admin only for their own", async () => {
  for (const person of ["adminA1", "teacherA1", "ownerB"]) {
    await expect(insert(person, "offers", newOffer())).rejects.toThrow(/row-level security/);
  }
  await expect(insert("adminA1", "offers", newOffer({ branch_id: people.branchA2 }))).rejects.toThrow(/row-level security/);
  await insert("adminA1", "offers", newOffer({ branch_id: people.branchA1 }));
  expect(await people.count("adminA1", "select 1 from offers")).toBe(1);
  expect(await people.count("adminA1", "update offers set name = 'Mine'")).toBe(0);
  for (const person of ["teacherA1", "studentA1", "ownerB", null]) expect(await people.count(person, "select 1 from offers")).toBe(0);
});

test("an offer goes once to each person who agreed, in the branches of the sender", async () => {
  expect(await send("ownerB", offer, [yes])).toBe(0);
  expect(await send("teacherA1", offer, [yes])).toBe(0);
  expect(await send("adminA1", offer, [yes, no, elsewhere], true)).toBe(1);
  expect(await send("ownerA", offer, [yes, no, elsewhere], true)).toBe(1);
  expect(await send("ownerA", offer, [yes, no, elsewhere])).toBe(0);
  const over = await insert("ownerA", "offers", newOffer({ ends_on: "2020-02-01" }), true);
  await expect(send("ownerA", over, [yes])).rejects.toThrow("offer_over");
  const { rows } = await people.owner.query("select name, details, (next_try_at at time zone 'Asia/Kolkata')::time as at from messages order by name");
  expect(rows.map((row) => row.name)).toEqual(["Elsewhere", "Yes"]);
  for (const row of rows) expect(row.at >= "09:00" && row.at < "21:00:01", row.at).toBe(true);
});

test("the link in a message stops the offers of that person, also the ones that wait", async () => {
  const { rows: [{ stop_code: code }] } = await people.owner.query("select stop_code from enquiries where id = $1", [yes]);
  const [seen] = await people.as(null, async (db) => (await db.query("select * from get_offer_choice($1)", [code])).rows);
  expect(seen).toMatchObject({ institute_name: "Institute a", offers_ok: true });
  await people.as(null, (db) => db.query("select stop_offers('wrong')"), true);
  await people.as(null, (db) => db.query("select stop_offers($1)", [code]), true);
  const { rows } = await people.owner.query("select name, offers_ok from enquiries where offers_ok");
  expect(rows).toEqual([{ name: "Elsewhere", offers_ok: true }]);
  const { rows: left } = await people.owner.query("select name from messages where status = 'queued'");
  expect(left).toEqual([{ name: "Elsewhere" }]);
  expect(await send("ownerA", await insert("ownerA", "offers", newOffer(), true), [yes])).toBe(0);
});

test("the public form shows only the offers that fit it", async () => {
  await insert("ownerA", "offers", newOffer({ name: "Other branch", branch_id: people.branchA2 }), true);
  await insert("ownerA", "offers", newOffer({ name: "Hidden", on_form: false }), true);
  await insert("ownerA", "offers", newOffer({ name: "Not yet", starts_on: "2998-01-01" }), true);
  await insert("ownerA", "enquiry_forms", { branch_id: people.branchA1, name: "Desk", code: "abcdefgh23" }, true);
  const [form] = await people.as(null, async (db) => (await db.query("select offers from get_enquiry_form('abcdefgh23')")).rows);
  expect(form.offers.map((item: { name: string }) => item.name)).toEqual(["Early bird 10%", "Early bird 10%"]);
  const submit = (ok: boolean) => people.as(null, (db) =>
    db.query("select submit_enquiry('abcdefgh23', 'Web Person', '9000000001', null, null, null, false, $1)", [ok]), true);
  await submit(true);
  const { rows } = await people.owner.query("select offers_ok from enquiries where name = 'Web Person'");
  expect(rows).toEqual([{ offers_ok: true }]);
});
