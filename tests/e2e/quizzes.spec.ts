import { expect, test, type Page } from "@playwright/test";
import { createInstitute, expectNoOverflow, invite, joinByInvitation, open, person } from "./people";

test("a quiz is prepared from the question bank, taken, marked and released", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.quiz.${tag}@example.com`;
  const [owner, teacher, student, second] = await Promise.all([71, 72, 73, 74].map((address) => person(browser, offset + address)));
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/quiz-${tag}-${name}.png`, fullPage: true });
  };

  await createInstitute(owner, `Quiz School ${tag}`, mail("owner"));
  for (const [page, name, role] of [[teacher, "Meera", "Teacher"], [student, "Rohan", "Student"], [second, "Sana", "Student"]] as const) {
    await invite(owner, mail(name.toLowerCase()), role);
    await joinByInvitation(page, `${name} ${role}`, mail(name.toLowerCase()));
  }
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Science");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Science", exact: true })).toBeVisible();
  await owner.getByLabel("Subject name").fill("Physics");
  await owner.getByRole("button", { name: "Add subject" }).click();
  await expect(owner.getByLabel("Chapters, one per line")).toBeVisible();
  await open(teacher, "Batches");
  await teacher.getByRole("link", { name: "Add a batch" }).click();
  await teacher.getByLabel("Batch name").fill("Morning");
  await teacher.getByLabel("Class starts at").fill("09:00");
  await teacher.getByLabel("Class ends at").fill("10:00");
  await teacher.getByRole("button", { name: "Add batch" }).click();
  await expect(teacher.getByRole("heading", { name: "Morning" })).toBeVisible();
  const batchUrl = teacher.url();
  await owner.goto(batchUrl);
  await owner.getByText("Add students").first().click();
  await owner.getByLabel("Rohan Student").check();
  await owner.getByLabel("Sana Student").check();
  await owner.getByRole("button", { name: "Add students" }).click();
  await expect(owner.getByRole("heading", { name: "Students (2)" })).toBeVisible();

  // The teacher writes four questions, one of each kind.
  await open(teacher, "Quizzes");
  await teacher.getByRole("link", { name: "Question bank" }).click();
  await teacher.getByRole("link", { name: "Add questions" }).click();
  const added = teacher.getByText("Question added. You can write the next one.");
  const question = teacher.getByLabel("Question", { exact: true });
  await question.fill("Which one is a unit of force?");
  await teacher.getByLabel("Option 1").fill("Joule");
  await teacher.getByLabel("Option 2").fill("Newton");
  await teacher.getByRole("button", { name: "Add question" }).click();
  await expect(teacher.getByText("Tick the right answer.")).toBeVisible();
  await expect(teacher.getByLabel("Option 2")).toHaveValue("Newton");
  await teacher.getByLabel("Right 2").check();
  await teacher.getByLabel("Explanation").fill("Named after Isaac Newton.");
  await teacher.getByRole("button", { name: "Add question" }).click();
  await expect(added).toBeVisible();
  await teacher.getByLabel("Kind of answer").selectOption("many");
  await question.fill("Which are vectors?");
  await teacher.getByLabel("Option 1").fill("Velocity");
  await teacher.getByLabel("Option 2").fill("Mass");
  await teacher.getByLabel("Option 3").fill("Force");
  await teacher.getByLabel("Right 1").check();
  await teacher.getByLabel("Right 3").check();
  await shot(teacher, "1-question");
  await teacher.getByRole("button", { name: "Add question" }).click();
  await expect(question).toHaveValue("");
  await teacher.getByLabel("Kind of answer").selectOption("number");
  await question.fill("What is g on Earth, in m/s²?");
  await teacher.getByLabel("Right answer").fill("9.8");
  await teacher.getByLabel("Allowed difference").fill("0.1");
  await teacher.getByRole("button", { name: "Add question" }).click();
  await expect(question).toHaveValue("");
  await teacher.getByLabel("Kind of answer").selectOption("written");
  await question.fill("Explain inertia.");
  await teacher.getByRole("button", { name: "Add question" }).click();
  await expect(question).toHaveValue("");

  // They prepare a quiz that is open now and closes tomorrow.
  await teacher.goto(batchUrl);
  await teacher.getByRole("link", { name: "Prepare a quiz" }).click();
  await teacher.getByLabel("Title").fill("Forces quiz");
  const day = await teacher.getByLabel("Closes on").inputValue();
  await teacher.getByLabel("Opens on").fill("2026-01-01");
  await teacher.getByLabel("Closes on").fill("2025-01-01");
  await teacher.getByRole("button", { name: "Save and choose questions" }).click();
  await expect(teacher.getByText("Close after the opening time.")).toBeVisible();
  await teacher.getByLabel("Closes on").fill(day);
  await teacher.getByLabel("Marks taken away for a wrong answer").fill("0.5");
  await teacher.getByLabel("Show results and right answers by itself").uncheck();
  await teacher.getByRole("button", { name: "Save and choose questions" }).click();
  await expect(teacher.getByRole("checkbox")).toHaveCount(4);
  for (const box of await teacher.getByRole("checkbox").all()) await box.check();
  await teacher.getByLabel("Marks for each", { exact: true }).fill("2");
  await shot(teacher, "2-choose");
  await teacher.getByRole("button", { name: "Add the ticked questions" }).click();
  await expect(teacher.getByRole("heading", { name: "Questions (4)" })).toBeVisible();
  const url = teacher.url();
  const written = teacher.getByRole("listitem").filter({ hasText: "Explain inertia." }).last();
  await written.getByText("Change marks").click();
  await written.getByLabel(/Marks for question/).fill("4");
  await written.getByRole("button", { name: "Save marks" }).click();
  await expect(teacher.getByText("Highest marks: 10.")).toBeVisible();

  // A student cannot open the draft, and sees no questions before they start.
  expect((await student.goto(url))!.status()).toBe(404);
  await teacher.getByRole("button", { name: "Show to students" }).click();
  await expect(teacher.getByText("Open now")).toBeVisible();
  await student.goto(`/i/${new URL(url).pathname.split("/")[2]}`);
  await expect(student.getByText("1 quiz is open for you now.")).toBeVisible();
  await student.getByRole("link", { name: "Open quizzes" }).click();
  await student.getByRole("link", { name: "Forces quiz" }).click();
  await expect(student.getByRole("button", { name: "Start now" })).toBeVisible();
  expect(await student.content()).not.toContain("inertia");
  await student.getByRole("button", { name: "Start now" }).click();
  await expect(student.getByRole("timer")).toHaveText(/^(30:00|29:\d\d)$/);
  expect(await student.content()).not.toContain("Isaac Newton");

  // Answers survive a lost connection and a closed page.
  await student.getByLabel("Newton").check();
  await expect(student.getByText("Saved", { exact: true })).toHaveCount(1);
  await student.context().setOffline(true);
  await student.getByLabel("Velocity").check();
  await expect(student.getByText("Not saved yet.")).toBeVisible();
  await student.context().setOffline(false);
  await expect(student.getByText("Saved", { exact: true })).toHaveCount(2, { timeout: 10_000 });
  await student.getByRole("textbox", { name: "What is g on Earth" }).fill("9.75");
  await student.getByRole("textbox", { name: "Explain inertia." }).fill("A body keeps its state of motion.");
  await expect(student.getByText("Saved", { exact: true })).toHaveCount(4);
  await shot(student, "3-taking");
  const order = await student.locator("legend").allTextContents();
  await student.reload();
  await expect(student.getByLabel("Newton")).toBeChecked();
  await expect(student.getByRole("textbox", { name: "Explain inertia." })).toHaveValue("A body keeps its state of motion.");
  expect(await student.locator("legend").allTextContents()).toEqual(order);
  await student.getByRole("button", { name: "Hand in my answers" }).click();
  await expect(student.getByText("Your answers are in. Your teacher will release the results.")).toBeVisible();
  await student.goto(`${url}/take`);
  await expect(student).toHaveURL(url);

  // The teacher marks the written answer. Newton 2, vectors -0.5, g 2 and inertia 3.
  await teacher.goto(url);
  await expect(teacher.getByText("1 finished, average 3.5 of 10")).toBeVisible();
  await teacher.getByRole("link", { name: "Rohan Student" }).click();
  await teacher.getByLabel("Marks out of 4").fill("5");
  await teacher.getByRole("button", { name: "Save marks" }).click();
  await expect(teacher.getByText("These marks are more than the highest marks.")).toBeVisible();
  await teacher.getByLabel("Marks out of 4").fill("3");
  await teacher.getByRole("button", { name: "Save marks" }).click();
  await expect(teacher.getByText("6.5 of 10 marks")).toBeVisible();
  await shot(teacher, "4-marking");

  // Closing it early lets the teacher release the results.
  await teacher.goto(`${url}/edit`);
  await teacher.getByLabel("Closes on").fill("2026-01-02");
  await teacher.getByRole("button", { name: "Save changes" }).click();
  await expect(teacher.getByText("A student has started already")).toBeVisible();

  // An exam on paper, with one student absent.
  await teacher.goto(batchUrl);
  await teacher.getByRole("link", { name: "Add an exam on paper" }).click();
  await teacher.getByLabel("Title").fill("Unit test");
  await teacher.getByLabel("Exam day").fill("2026-01-05");
  await teacher.getByLabel("Highest marks").fill("50");
  await teacher.getByRole("button", { name: "Save exam" }).click();
  await teacher.getByLabel("Rohan Student").fill("51");
  await teacher.getByLabel("Absent").last().check();
  await teacher.getByRole("button", { name: "Save marks" }).click();
  await expect(teacher.getByText("The highest marks are 50.")).toBeVisible();
  await teacher.getByLabel("Rohan Student").fill("41.5");
  await teacher.getByRole("button", { name: "Save marks" }).click();
  await expect(teacher.getByText("Marks saved for 2 students.")).toBeVisible();
  await shot(teacher, "5-paper");
  const exam = teacher.url();
  expect((await student.goto(exam))!.status()).toBe(404);
  await teacher.getByRole("button", { name: "Release results" }).click();
  await expect(teacher.getByText("Results are out")).toBeVisible();
  await student.goto(exam);
  await expect(student.getByText("41.5 of 50 marks")).toBeVisible();
  await second.goto(exam);
  await expect(second.getByText("Absent")).toBeVisible();
  await expect(second.getByText("41.5")).toHaveCount(0);

  // The mark sheet brings both together: 6.5 of 10 and 41.5 of 50.
  await teacher.goto(batchUrl);
  await shot(teacher, "6-batch");
  await teacher.getByRole("link", { name: "Mark sheet" }).click();
  await expect(teacher.getByRole("row", { name: /Rohan Student 80% 41.5 6.5|Rohan Student 80% 6.5 41.5/ })).toBeVisible();
  await expect(teacher.getByRole("row", { name: /Sana Student 0%/ })).toContainText("Absent");
  await shot(teacher, "7-marks");
  await owner.goto(url.replace(/quizzes.*/, "activity"));
  await expect(owner.getByText("prepared the quiz Forces quiz.")).toBeVisible();
  await shot(owner, "8-activity");
});

test("time runs out by itself, and results with right answers come out when the quiz closes", async ({ browser }, info) => {
  test.skip(info.project.name === "phone", "The rules are the same on every screen, and this waits for a real minute.");
  test.setTimeout(240_000);
  const [owner, student] = await Promise.all([75, 76].map((address) => person(browser, address)));
  await createInstitute(owner, "Clock School", "owner.clock@example.com");
  await invite(owner, "tara.clock@example.com", "Student");
  await joinByInvitation(student, "Tara Student", "tara.clock@example.com");
  await open(owner, "Courses");
  const slug = new URL(owner.url()).pathname.split("/")[2];
  await owner.getByLabel("Course name").fill("Numbers");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Numbers", exact: true })).toBeVisible();
  await owner.getByLabel("Subject name").fill("Maths");
  await owner.getByRole("button", { name: "Add subject" }).click();
  await expect(owner.getByLabel("Chapters, one per line")).toBeVisible();
  await open(owner, "Batches");
  await owner.getByRole("link", { name: "Add a batch" }).click();
  await owner.getByLabel("Batch name").fill("Evening");
  await owner.getByLabel("Class starts at").fill("18:00");
  await owner.getByLabel("Class ends at").fill("19:00");
  await owner.getByRole("button", { name: "Add batch" }).click();
  await owner.getByText("Add students").first().click();
  await owner.getByLabel("Tara Student").check();
  await owner.getByRole("button", { name: "Add students" }).click();
  await expect(owner.getByRole("heading", { name: "Students (1)" })).toBeVisible();
  const batchUrl = owner.url();
  await owner.goto(`/i/${slug}/questions/new`);
  await owner.getByLabel("Kind of answer").selectOption("number");
  await owner.getByLabel("Question", { exact: true }).fill("What is 6 × 7?");
  await owner.getByLabel("Right answer").fill("42");
  await owner.getByLabel("Explanation").fill("Six sevens.");
  await owner.getByRole("button", { name: "Add question" }).click();
  await expect(owner.getByText("Question added.")).toBeVisible();

  await owner.goto(`${batchUrl}/quizzes/new`);
  await owner.getByLabel("Title").fill("Quick one");
  await owner.getByLabel("Minutes for each student").fill("5");
  await owner.getByLabel("Opens on").fill("2026-01-01");
  // Two full minutes from now at most, in the institute's own time.
  const closes = new Date(Date.now() + 120_000);
  const local = (options: Intl.DateTimeFormatOptions, locale: string) => new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", ...options }).format(closes);
  await owner.getByLabel("Closes on").fill(local({ dateStyle: "short" }, "en-CA"));
  await owner.getByLabel("Closes at").fill(local({ timeStyle: "short" }, "en-GB"));
  await owner.getByRole("button", { name: "Save and choose questions" }).click();
  await expect(owner.getByLabel("Marks for each", { exact: true })).toBeVisible();
  await owner.getByRole("checkbox").check();
  await owner.getByRole("button", { name: "Add the ticked questions" }).click();
  await owner.getByRole("button", { name: "Show to students" }).click();
  await expect(owner.getByText("Open now")).toBeVisible();

  await student.goto(owner.url());
  await student.getByRole("button", { name: "Start now" }).click();
  await student.getByRole("textbox", { name: "What is 6 × 7?" }).fill("42");
  await expect(student.getByText("Saved", { exact: true })).toBeVisible();
  // Nobody presses anything. The page hands in, and the right answer shows once the quiz has closed.
  await expect(student).toHaveURL(owner.url(), { timeout: 130_000 });
  await expect(student.getByText("1 of 1 marks").first()).toBeVisible();
  await expect(student.getByText("Six sevens.")).toBeVisible();
});
