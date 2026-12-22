import { expect, test, type Page } from "@playwright/test";
import { fillSignUp, invite, joinByInvitation, person } from "./people";

const open = (page: Page, name: string) => page.getByRole("navigation").getByRole("link", { name, exact: true }).click();

test("a course is planned, taught in a batch and followed by a student", async ({ browser }, info) => {
  test.setTimeout(60_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.teach.${tag}@example.com`;
  const owner = await person(browser, offset + 21);
  const teacher = await person(browser, offset + 22);
  const student = await person(browser, offset + 23);
  const second = await person(browser, offset + 24);

  await owner.goto("/sign-up");
  await fillSignUp(owner, "Asha Owner", mail("owner"));
  await owner.getByRole("link", { name: "Create an institute" }).click();
  await owner.getByLabel("Institute name").fill(`Code School ${tag}`);
  await owner.getByRole("button", { name: "Create institute" }).click();
  await owner.getByLabel("Branch name").fill("Pune");
  await owner.getByLabel("Short code").fill("PUNE");
  await owner.getByRole("button", { name: "Add branch" }).click();
  await expect(owner.getByRole("heading", { name: "Pune" })).toBeVisible();
  await invite(owner, mail("teacher"), "Teacher");
  await joinByInvitation(teacher, "Meera Teacher", mail("teacher"));
  await invite(owner, mail("student"), "Student");
  await joinByInvitation(student, "Rohan Student", mail("student"));
  await invite(owner, mail("second"), "Student");
  await joinByInvitation(second, "Sana Student", mail("second"));

  // The owner builds a course with two subjects.
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Full Stack Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  const coursePage = async () => {
    await open(owner, "Courses");
    await owner.getByRole("link", { name: "Full Stack Python" }).click();
  };
  await owner.getByLabel("Subject name").fill("Python");
  await owner.getByRole("button", { name: "Add subject" }).click();
  await owner.getByLabel("Chapters, one per line").fill("Basics\n\nFunctions");
  await owner.getByRole("button", { name: "Add chapters" }).click();
  await expect(owner.getByRole("heading", { name: "2. Functions" })).toBeVisible();
  await owner.getByLabel("Topics, one per line").first().fill("Loops\nVariables\nMistake");
  await owner.getByRole("button", { name: "Add topics" }).first().click();
  await expect(owner.getByText("Variables", { exact: true })).toBeVisible();

  // Move Variables to the top, and remove a mistake.
  const item = (name: string) => owner.getByRole("listitem").filter({ has: owner.getByText(name, { exact: true }) }).last();
  await item("Variables").getByText("Edit").click();
  await item("Variables").getByLabel("Place in list").fill("1");
  await item("Variables").getByRole("button", { name: "Save" }).click();
  const topics = owner.getByRole("listitem").filter({ hasText: "1. Basics" }).getByRole("listitem");
  await expect(topics.first()).toContainText("Variables");
  await item("Mistake").getByText("Edit").click();
  await item("Mistake").getByRole("button", { name: "Remove this topic" }).click();
  await expect(topics).toHaveCount(2);

  await coursePage();
  await expect(owner.getByText("Chapters: 2. Topics: 2.")).toBeVisible();
  await owner.getByLabel("Subject name").fill("Python");
  await owner.getByRole("button", { name: "Add subject" }).click();
  await expect(owner.getByText("Another subject already has this name.")).toBeVisible();
  await owner.getByLabel("Subject name").fill("SQL");
  await owner.getByRole("button", { name: "Add subject" }).click();
  await expect(owner.getByRole("heading", { name: "SQL syllabus" })).toBeVisible();

  // The teacher makes a batch. A mistake in the form keeps what was typed.
  const base = new URL(teacher.url()).pathname;
  await open(teacher, "Batches");
  await teacher.getByRole("link", { name: "Add a batch" }).click();
  await teacher.getByLabel("Batch name").fill("January morning");
  await teacher.getByLabel("Tue").uncheck();
  await teacher.getByLabel("Sun").check();
  await teacher.getByLabel("Class starts at").fill("09:00");
  await teacher.getByLabel("Class ends at").fill("08:00");
  await teacher.getByRole("button", { name: "Add batch" }).click();
  await expect(teacher.getByText("End after the start time.")).toBeVisible();
  await expect(teacher.getByLabel("Tue")).not.toBeChecked();
  await expect(teacher.getByLabel("Sun")).toBeChecked();
  await teacher.getByLabel("Class ends at").fill("10:30");
  await teacher.getByRole("button", { name: "Add batch" }).click();
  await expect(teacher.getByRole("heading", { name: "January morning" })).toBeVisible();
  await expect(teacher.getByText("Meera Teacher").last()).toBeVisible();
  await expect(teacher.getByText("Add students")).toHaveCount(0);
  const batchUrl = teacher.url();

  // The owner assigns the student, and nobody else sees the batch.
  await owner.goto(batchUrl);
  await owner.getByText("Add students").first().click();
  await owner.getByLabel("Rohan Student").check();
  await owner.getByRole("button", { name: "Add students" }).click();
  await expect(owner.getByRole("heading", { name: "Students (1)" })).toBeVisible();
  expect((await second.goto(batchUrl))?.status()).toBe(404);
  expect((await second.goto(`${base}/courses`))?.status()).toBe(404);

  // The teacher ticks a topic and shares a note. The student sees both.
  await teacher.reload();
  await teacher.getByRole("checkbox", { name: "Variables" }).click();
  await expect(teacher.getByRole("checkbox", { name: "Variables" })).toBeChecked();
  await expect(teacher.getByText("50% complete, 1 of 2 topics").first()).toBeVisible();
  await teacher.getByText("Share a note").first().click();
  await teacher.getByLabel("Title").fill("Week one slides");
  await teacher.getByLabel("Link", { exact: true }).fill("https://example.com/slides");
  await teacher.getByLabel("Topic", { exact: true }).selectOption("Variables");
  await teacher.getByRole("button", { name: "Share note" }).click();
  await expect(teacher.getByRole("link", { name: "Week one slides" })).toBeVisible();

  await student.goto(base);
  await expect(student.getByText("50% complete, 1 of 2 topics")).toBeVisible();
  await student.getByRole("link", { name: "January morning" }).click();
  await expect(student.getByRole("link", { name: "Week one slides" })).toBeVisible();
  await expect(student.getByText("Meera Teacher")).toBeVisible();
  await expect(student.getByRole("checkbox")).toHaveCount(0);
  await expect(student.getByRole("link", { name: "Edit batch" })).toHaveCount(0);
  await expect(student.getByRole("heading", { name: /^Students/ })).toHaveCount(0);
  expect((await student.goto(`${batchUrl}/edit`))?.status()).toBe(404);

  // Unticking takes the progress back, and the workload and history are right.
  await teacher.getByRole("checkbox", { name: "Variables" }).click();
  await expect(teacher.getByText("0% complete, 0 of 2 topics").first()).toBeVisible();
  await open(owner, "Batches");
  await expect(owner.getByRole("row", { name: "Meera Teacher Pune 1 1" })).toBeVisible();
  await open(owner, "Activity");
  await expect(owner.getByText("added Rohan Student to the batch January morning.")).toBeVisible();
  await expect(owner.getByText("marked Variables as not completed in the batch January morning.")).toBeVisible();

  const shots: [Page, string, string][] = [
    [owner, `${base}/courses`, "courses"], [owner, `${base}/batches`, "batches"], [owner, batchUrl, "batch-owner"],
    [owner, base, "overview"], [teacher, base, "teacher"], [student, batchUrl, "batch-student"],
  ];
  for (const [page, url, name] of shots) {
    await page.goto(url);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/p1-${tag}-${name}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  }
  await coursePage();
  await owner.getByRole("link", { name: "Python", exact: true }).click();
  await expect(owner.getByRole("heading", { name: "Python syllabus" })).toBeVisible();
  if (process.env.SCREENSHOTS) await owner.screenshot({ path: `${process.env.SCREENSHOTS}/p1-${tag}-syllabus.png`, fullPage: true });
});
