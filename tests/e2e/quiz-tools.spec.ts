import { expect, test } from "@playwright/test";
import { createBatch, createCourse, createInstitute, invite, joinByInvitation, open, person, pictures } from "./people";

test("questions with pictures, formulas and AI drafts, a random quiz, and work that returns by itself", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.tools.${tag}@example.com`;
  const [owner, student] = await Promise.all([17, 18].map((address) => person(browser, offset + address)));
  const shot = pictures("tools", tag);

  await createInstitute(owner, `Tools School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await invite(owner, mail("rohan"), "Student");
  await joinByInvitation(student, "Rohan Student", mail("rohan"));
  await createCourse(owner, "Mathematics", "Algebra");
  const batch = await createBatch(owner, "Morning", ["Rohan Student"]);
  await open(owner, "Settings");
  await owner.getByRole("link", { name: "AI assistant" }).click();
  await owner.getByRole("button", { name: "Turn on" }).click();
  await expect(owner.getByRole("button", { name: "Turn off" })).toBeVisible();

  // A question with a picture and a formula.
  await owner.goto(`${base}/questions/new`);
  await owner.getByLabel("Question", { exact: true }).fill("Which is $\\frac{1}{2} + \\frac{1}{4}$ of the picture?");
  await owner.getByLabel("Picture, if the question needs one").setInputFiles({ name: "circle.png", mimeType: "image/png", buffer: await student.screenshot() });
  await expect(owner.getByLabel("Change the picture")).toBeVisible();
  await owner.getByLabel("Option 1").fill("$\\frac{3}{4}$");
  await owner.getByLabel("Option 2").fill("$\\frac{2}{6}$");
  await owner.getByLabel("Right 1").check();
  await shot(owner, "1-question");
  await owner.getByRole("button", { name: "Add question" }).click();
  await expect(owner.getByText("Question added. You can write the next one.")).toBeVisible();

  // The assistant drafts two usable questions, and only the ticked one is kept.
  await owner.goto(`${base}/questions`);
  await expect(owner.locator(".katex").first()).toBeVisible();
  await owner.getByRole("link", { name: "Draft with AI" }).click();
  await owner.getByLabel("How many questions").fill("3");
  await owner.getByLabel("A number").check();
  await owner.getByLabel("Your wishes or material").fill("Easy, for class 8");
  await owner.getByRole("button", { name: "Write the questions" }).click();
  await expect(owner.getByRole("button", { name: "Add the ticked questions" })).toBeVisible({ timeout: 30_000 });
  await expect(owner.getByRole("checkbox")).toHaveCount(2);
  await expect(owner.getByText("no right option")).toHaveCount(0);
  await shot(owner, "2-drafts");
  for (const box of await owner.getByRole("checkbox").all()) await box.check();
  await owner.getByRole("button", { name: "Add the ticked questions" }).click();
  await expect(owner.getByRole("button", { name: "Add the ticked questions" })).toHaveCount(0);
  await owner.goto(`${base}/questions`);
  await expect(owner.locator(".katex").nth(3)).toBeVisible();
  await shot(owner, "3-bank");

  // Each student gets two of the three questions.
  await owner.goto(batch);
  await owner.getByRole("link", { name: "Prepare a quiz" }).click();
  await owner.getByLabel("Title").fill("Fractions");
  await owner.getByLabel("Opens on").fill("2026-01-01");
  await owner.getByLabel("Questions for each student").fill("2");
  await owner.getByRole("button", { name: "Save and choose questions" }).click();
  await owner.getByText("at random", { exact: false }).first().click();
  await owner.getByLabel("How many questions").fill("3");
  await owner.getByLabel("Marks for each question").fill("2");
  await owner.getByRole("button", { name: "Add at random" }).click();
  await expect(owner.getByRole("heading", { name: "Questions (3)" })).toBeVisible();
  await expect(owner.getByText("Highest marks: 4.")).toBeVisible();
  await shot(owner, "4-quiz");
  const quiz = owner.url();
  await owner.getByRole("button", { name: "Show to students" }).click();
  await expect(owner.getByText("Open now")).toBeVisible();
  await student.goto(quiz);
  await student.getByRole("button", { name: "Start now" }).click();
  await expect(student.getByRole("timer")).toBeVisible();
  await expect(student.locator("legend, label").filter({ has: student.locator(".katex") }).first()).toBeVisible();
  const picture = student.locator("main img");
  await expect(student.locator("legend")).toHaveCount(2);
  if ((await picture.count()) > 0) expect(await picture.first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await shot(student, "5-taking");
  await student.getByRole("button", { name: "Hand in my answers" }).click();
  await expect(student.getByText(/Your answers are in/)).toBeVisible();

  // Marks by criteria. The assistant is sure, so the work returns without the teacher.
  await owner.goto(batch);
  await owner.getByRole("link", { name: "Give an assignment" }).click();
  await owner.getByLabel("Title").fill(`Proof ${tag}`);
  await owner.getByText("Marks by criteria").click();
  await owner.getByLabel("Criterion 1").fill("Method");
  await owner.getByLabel("Marks 1").fill("6");
  await owner.getByLabel("Criterion 2").fill("Answer");
  await owner.getByLabel("Marks 2").fill("4");
  await owner.getByLabel("Let the AI assistant return work without me when it is sure").check();
  await shot(owner, "6-criteria");
  await owner.getByRole("button", { name: "Give assignment" }).click();
  await expect(owner.getByRole("heading", { name: `Proof ${tag}` })).toBeVisible();
  const work = owner.url();
  await student.goto(work);
  await expect(student.getByText("6 marks")).toBeVisible();
  await student.getByLabel("Answer or note for your teacher").fill("Let x be even.");
  await student.getByRole("button", { name: "Hand in" }).click();
  await expect(student.getByText(/^Handed in on/)).toBeVisible();
  await expect(async () => {
    await student.goto(work);
    await expect(student.getByText("10 of 10 marks").first()).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(student.getByText("6 of 6")).toBeVisible();
  await shot(student, "7-returned");
});
