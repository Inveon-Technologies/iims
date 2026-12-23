import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createBatch, createCourse, createInstitute, invite, joinByInvitation, open, PASSWORD, person, pictures } from "./people";

test("notices, holidays, notes as files and text, search, badges and a copied course", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.every.${tag}@example.com`;
  const [owner, student] = await Promise.all([44, 45].map((address) => person(browser, offset + address)));
  const shot = pictures("every", tag);

  await createInstitute(owner, `Every School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await invite(owner, mail("rohan"), "Student");
  await joinByInvitation(student, "Rohan Student", mail("rohan"));
  await createCourse(owner, "Physics", "Motion", "Inertia");
  const batch = await createBatch(owner, "Morning", ["Rohan Student"]);

  await open(owner, "Notices");
  await owner.getByLabel("Title").fill("Parents' meeting");
  await owner.getByLabel("Text").fill("On Saturday at 5 pm.");
  await owner.getByLabel("Where").selectOption({ label: "Morning" });
  await owner.getByRole("button", { name: "Send notice" }).click();
  await expect(owner.getByRole("heading", { name: "Parents' meeting" })).toBeVisible();
  await shot(owner, "1-notices");
  await student.goto(base);
  await expect(student.getByText("You have 1 new notice.")).toBeVisible();
  // The page tells the server by itself that it was opened.
  const read = student.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/notices"));
  await student.goto(`${base}/notices`);
  await expect(student.getByText("On Saturday at 5 pm.")).toBeVisible();
  await read;
  await expect(student.getByRole("button", { name: "Send notice" })).toHaveCount(0);
  await student.goto(base);
  await expect(student.getByText("You have 1 new notice.")).toHaveCount(0);

  // A holiday next month takes the class out of the calendar.
  await open(owner, "Calendar");
  await owner.getByLabel("Name").fill("Winter break");
  const day = `${new Date().getUTCFullYear() + 1}-01-04`;
  await owner.getByLabel("First day").fill(day);
  await owner.getByRole("button", { name: "Add holiday" }).click();
  await expect(owner.getByRole("button", { name: "Remove the holiday Winter break" })).toBeVisible();
  await owner.goto(`${base}/calendar?month=${day.slice(0, 7)}`);
  await expect(owner.getByText("Winter break").filter({ visible: true }).first()).toBeVisible();
  await shot(owner, "2-calendar");

  // A note as a file and one written here, with a formula.
  await owner.goto(batch);
  await owner.getByText("Share files", { exact: true }).click();
  await owner.getByLabel("Files to share").setInputFiles({ name: "Newton laws.pdf", mimeType: "application/pdf", buffer: await student.pdf() });
  await expect(owner.getByRole("link", { name: /Newton laws/ })).toBeVisible();
  await owner.getByText("Share a note", { exact: true }).click();
  await owner.getByLabel("Title").fill("Force formula");
  await owner.getByLabel("Or write the note").fill("Force is $F = ma$ in newton.");
  await owner.getByRole("button", { name: "Share note" }).click();
  await expect(owner.getByRole("link", { name: "Force formula" })).toBeVisible();
  await shot(owner, "3-batch");
  await student.goto(batch);
  const file = await student.request.get((await student.getByRole("link", { name: /Newton laws/ }).getAttribute("href"))!);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  await student.getByRole("link", { name: "Force formula" }).click();
  await expect(student.locator(".katex")).toBeVisible();
  await shot(student, "4-note");

  await open(student, "Search");
  await student.getByRole("searchbox").fill("newton");
  await student.getByRole("searchbox").press("Enter");
  await expect(student.getByRole("link", { name: /Newton laws/ })).toBeVisible();
  await expect(student.getByRole("link", { name: "Force formula" })).toBeVisible();
  await shot(student, "5-search");
  await open(student, "Progress");
  await expect(student.getByText("Hardly ever absent")).toBeVisible();
  await shot(student, "6-badges");

  await open(owner, "Courses");
  await owner.getByRole("link", { name: "Physics" }).click();
  await owner.getByText("Copy this course").click();
  await owner.getByLabel("Name of the new course").fill("Physics evening");
  await owner.getByRole("button", { name: "Copy course" }).click();
  await expect(owner.getByRole("heading", { name: "Physics evening", exact: true })).toBeVisible();
  await expect(owner.getByText("Motion").first()).toBeVisible();
});

/** The code that an app on a phone shows for this secret. */
function phoneCode(secret: string) {
  const bits = [...secret.replace(/=+$/, "")].map((letter) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(time).digest();
  const start = hash[19] & 15;
  return String((hash.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

test("two-step sign-in, one device for students, consent of a parent, and a copy of the data", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.safe.${tag}@example.com`;
  const [owner, student, again, tablet] = await Promise.all([46, 47, 48, 49].map((address) => person(browser, offset + address)));
  const shot = pictures("safe", tag);

  await createInstitute(owner, `Safe School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await createCourse(owner, "Drawing", "Lines");
  await invite(owner, mail("rohan"), "Student");
  await joinByInvitation(student, "Rohan Student", mail("rohan"));

  // The rule sends the owner to set up the second step first.
  await open(owner, "Settings");
  await owner.getByRole("link", { name: "Sign-in rules" }).click();
  await owner.getByLabel(/must sign in with two steps/).check();
  await owner.getByLabel("Devices for each student").fill("1");
  await owner.getByRole("button", { name: "Save rules" }).click();
  await expect(async () => {
    await owner.goto(base);
    await expect(owner).toHaveURL(/account\/security\?needed=1/, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await owner.getByLabel("Your password").fill(PASSWORD);
  await owner.getByRole("button", { name: "Turn on two steps" }).click();
  const secret = await owner.locator("span.font-mono").innerText();
  const spare = await owner.locator("ul.font-mono li").first().innerText();
  await shot(owner, "1-set-up");
  await owner.getByLabel("Code").fill(phoneCode(secret));
  await owner.getByRole("button", { name: "Finish" }).click();
  await expect(owner.getByText("Turn it off")).toBeVisible();
  await shot(owner, "2-on");
  await owner.goto(base);
  await expect(owner.getByRole("heading", { name: "Overview" })).toBeVisible();

  // A second computer needs a code too. A spare code works once.
  await again.goto("/sign-in");
  await again.getByLabel("Email").fill(mail("owner"));
  await again.getByLabel("Password").fill(PASSWORD);
  await again.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(again.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await shot(again, "3-code");
  await again.getByLabel("Code", { exact: true }).fill("000000");
  await again.getByRole("button", { name: "Continue" }).click();
  await expect(again.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
  await again.getByRole("button", { name: "I do not have my phone" }).click();
  await again.getByLabel("Spare code").fill(spare);
  await again.getByRole("button", { name: "Continue" }).click();
  await expect(again.getByRole("heading", { name: "Your institutes" })).toBeVisible();

  // The student signs in on a tablet, which signs out the first device.
  await tablet.goto("/sign-in");
  await tablet.getByLabel("Email").fill(mail("rohan"));
  await tablet.getByLabel("Password").fill(PASSWORD);
  await tablet.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(tablet.getByRole("heading", { name: "Your institutes" })).toBeVisible();
  await student.goto(base);
  await expect(student).toHaveURL(/sign-in/);
  await tablet.goto("/account/security");
  const [download] = await Promise.all([tablet.waitForEvent("download"), tablet.getByRole("link", { name: "Download my data" }).click()]);
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data.account.email).toBe(mail("rohan"));
  expect(data.memberships).toHaveLength(1);

  // A child gets no invitation before a parent has agreed.
  await owner.goto(`${base}/admissions/new`);
  await owner.getByLabel("Student name").fill("Little Asha");
  await owner.getByLabel("Phone", { exact: true }).fill("9876512345");
  await owner.getByLabel("Email", { exact: true }).fill(mail("asha"));
  await owner.getByLabel("Date of birth").fill(`${new Date().getUTCFullYear() - 12}-05-01`);
  await owner.getByRole("button", { name: "Admit student" }).click();
  await expect(owner.getByRole("heading", { name: "Little Asha" })).toBeVisible();
  await expect(owner.getByText(/consent/i).first()).toBeVisible();
  await shot(owner, "4-consent");
  await expect(owner.getByRole("button", { name: "Send invitation" })).toHaveCount(0);
  await owner.getByText("Consent of a parent, for a student under 18").click();
  await owner.getByLabel("Who agreed").fill("Ravi Patil");
  await owner.getByLabel("How", { exact: true }).fill("Signed form");
  await owner.getByLabel("On", { exact: true }).fill("2026-12-01");
  await owner.getByRole("button", { name: "Save details" }).click();
  await expect(owner.getByRole("button", { name: "Send invitation" })).toBeVisible();
});

test("enquiries come from a spreadsheet and from the institute's own website", async ({ browser, request }, info) => {
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const owner = await person(browser, offset + 50);
  const shot = pictures("lists", tag);
  await createInstitute(owner, `Lists School ${tag}`, `owner.lists.${tag}@example.com`);
  await createCourse(owner, "Python", "Basics of code");

  await open(owner, "Enquiries");
  await owner.getByRole("link", { name: "Import a list" }).click();
  const rows = owner.getByLabel("Enquiries");
  await rows.fill("Name\tMobile\tCourse\tSource\nAsha Patil\t9876543210\tPython\tJustdial\nRavi\t12\tCooking\t");
  await owner.getByRole("button", { name: "Check" }).click();
  await expect(owner.getByText("There is no open course “Cooking”.")).toBeVisible();
  await shot(owner, "1-problems");
  await rows.fill("Name\tMobile\tCourse\tSource\nAsha Patil\t9876543210\tPython\tJustdial\nRavi Kale\t9876543211\t\t");
  await owner.getByRole("button", { name: "Check" }).click();
  await shot(owner, "2-checked");
  await owner.getByRole("button", { name: /^Add 2/ }).click();
  await owner.getByRole("link", { name: "Open enquiries" }).click();
  await expect(owner.getByText("Ravi Kale").first()).toBeVisible();
  await owner.getByRole("link", { name: "Asha Patil" }).first().click();
  await expect(owner.getByText("Source: Justdial").first()).toBeVisible();

  // The page of a form gives the code for another website.
  await open(owner, "Enquiries");
  await owner.getByRole("link", { name: "Form links" }).click();
  await owner.getByLabel("Form name").fill("Website");
  await owner.getByRole("button", { name: "Create form" }).click();
  await owner.getByText("Use it on your own website").click();
  await shot(owner, "3-website");
  const address = /action="([^"]+)"/.exec(await owner.locator("pre").innerText())![1];
  const headers = { "x-forwarded-for": `10.0.1.${offset + 50}` };
  const wrong = await request.post(address, { data: { name: "Wes", phone: "1" }, headers });
  expect(wrong.status()).toBe(400);
  expect(await wrong.json()).toHaveProperty("fields.phone");
  expect((await request.post(address, { data: { name: "Wes Web", phone: "9812300001", course: "python" }, headers })).status()).toBe(201);
  const plain = await request.post(address, { form: { name: "Fay Form", phone: "9812300002", course: "Cooking" }, headers, maxRedirects: 0 });
  expect(plain.status()).toBe(303);
  expect(plain.headers().location).toContain("/thanks");
  expect((await request.post(address.replace(/[^/]+$/, "nothing1"), { data: { name: "Wes Web", phone: "9812300001" }, headers })).status()).toBe(404);
  await open(owner, "Enquiries");
  await expect(owner.getByText("Wes Web").first()).toBeVisible();
  await expect(owner.getByText("Fay Form").first()).toBeVisible();
});
