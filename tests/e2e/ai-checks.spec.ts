import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { MAIL_DIR } from "./mail";
import { createInstitute, expectNoOverflow, invite, joinByInvitation, open, person } from "./people";

test("the assistant suggests marks, and the teacher decides", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.ai.${tag}@example.com`;
  const [owner, teacher, student, second] = await Promise.all([36, 37, 38, 39].map((address) => person(browser, offset + address)));
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/ai-${tag}-${name}.png`, fullPage: true });
  };

  await createInstitute(owner, `AI School ${tag}`, mail("owner"));
  for (const [page, name, role] of [[teacher, "Meera", "Teacher"], [student, "Rohan", "Student"], [second, "Sana", "Student"]] as const) {
    await invite(owner, mail(name.toLowerCase()), role);
    await joinByInvitation(page, `${name} ${role}`, mail(name.toLowerCase()));
  }
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Python", exact: true })).toBeVisible();
  await open(owner, "Batches");
  await owner.getByRole("link", { name: "Add a batch" }).click();
  await owner.getByLabel("Batch name").fill("Morning");
  await owner.getByLabel("Class starts at").fill("09:00");
  await owner.getByLabel("Class ends at").fill("10:00");
  await owner.getByRole("button", { name: "Add batch" }).click();
  await expect(owner.getByRole("heading", { name: "Morning" })).toBeVisible();
  await owner.getByText("Add students").first().click();
  await owner.getByLabel("Rohan Student").check();
  await owner.getByLabel("Sana Student").check();
  await owner.getByRole("button", { name: "Add students" }).click();
  await expect(owner.getByRole("heading", { name: "Students (2)" })).toBeVisible();

  const title = `Loops ${tag}`;
  await owner.getByRole("link", { name: "Give an assignment" }).click();
  await owner.getByLabel("Title").fill(title);
  await owner.getByLabel("What to do").fill("Solve both questions.");
  await owner.getByLabel("Marking guide").fill("Ten marks for each question.");
  await owner.getByRole("button", { name: "Give assignment" }).click();
  await expect(owner.getByRole("heading", { name: title })).toBeVisible();
  const url = owner.url();
  const photo = await student.screenshot();
  await student.goto(url);
  await student.getByLabel("Add photos of your pages, or a PDF").setInputFiles({ name: "page-1.png", mimeType: "image/png", buffer: photo });
  await expect(student.getByRole("link", { name: "page-1.jpg" })).toBeVisible();
  await second.goto(url);
  await second.getByLabel("Answer or note for your teacher").fill("for i in range(5): print(i)");
  for (const page of [student, second]) {
    await page.getByRole("button", { name: "Hand in" }).click();
    await expect(page.getByText(/^Handed in on/)).toBeVisible();
  }

  // Nobody sees the assistant until the owner turns it on.
  await owner.goto(url);
  await expect(owner.getByText(/AI/).filter({ hasText: "assistant" })).toHaveCount(0);
  await open(owner, "Settings");
  await owner.getByRole("link", { name: "AI assistant" }).click();
  await shot(owner, "settings");
  await owner.getByRole("button", { name: "Turn on" }).click();
  await expect(owner.getByRole("button", { name: "Turn off" })).toBeVisible();

  // The page shows the suggestions by itself when they are ready.
  await owner.goto(url);
  await owner.getByRole("button", { name: "Check all with AI" }).click();
  await expect(owner.getByText("Checked by AI")).toHaveCount(2, { timeout: 30_000 });
  await expect(owner.getByRole("button", { name: "Check all with AI" })).toHaveCount(0);
  await shot(owner, "list");
  const sent = await readFile(path.join(MAIL_DIR, `claude-Loops-${tag}.txt`), "utf8");
  expect(sent).toContain("Ten marks for each question.");
  expect(sent).not.toMatch(/Rohan|Sana|example\.com/);

  await owner.getByRole("link", { name: "Rohan Student" }).click();
  await expect(owner.getByText("14.5 of 20")).toBeVisible();
  await expect(owner.getByText("Please check: The second line on the photo is hard to read.")).toBeVisible();
  await expect(owner.getByLabel("Marks out of 20")).toHaveValue("");
  await student.reload();
  await expect(student.getByText("14.5")).toHaveCount(0);
  await owner.getByRole("link", { name: "Use this suggestion" }).click();
  await expect(owner.getByLabel("Marks out of 20")).toHaveValue("14.5");
  await shot(owner, "marking");
  await owner.getByLabel("Marks out of 20").fill("16");
  await owner.getByRole("button", { name: "Return with marks" }).click();
  await expect(owner.getByRole("heading", { name: "Sana Student" })).toBeVisible();
  await expect(owner.getByLabel("Marks out of 20")).toHaveValue("");
  await student.reload();
  await expect(student.getByText("16 of 20 marks").first()).toBeVisible();
  await expect(student.getByText("Look again at step 3 of question 2.")).toBeVisible();
});
