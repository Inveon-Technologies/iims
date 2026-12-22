import { expect, test, type Page } from "@playwright/test";
import { createInstitute, expectNoOverflow, invite, joinByInvitation, open, person } from "./people";

test("an online class is planned, joined, asked about, recorded and rated", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.live.${tag}@example.com`;
  const [owner, teacher, student, second] = await Promise.all([81, 82, 83, 84].map((address) => person(browser, offset + address)));
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/live-${tag}-${name}.png`, fullPage: true });
  };

  await createInstitute(owner, `Live School ${tag}`, mail("owner"));
  for (const [page, name, role] of [[teacher, "Meera", "Teacher"], [student, "Rohan", "Student"], [second, "Sana", "Student"]] as const) {
    await invite(owner, mail(name.toLowerCase()), role);
    await joinByInvitation(page, `${name} ${role}`, mail(name.toLowerCase()));
  }
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Python", exact: true })).toBeVisible();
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

  // The class lasts the whole day, so that it is on now whenever this test runs.
  await teacher.getByRole("link", { name: "Plan a class" }).click();
  await teacher.getByLabel("Title").fill("Loops, live");
  await teacher.getByRole("button", { name: "Plan class" }).click();
  await expect(teacher.getByText("Paste the link of the online class.")).toBeVisible();
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", timeStyle: "short" }).format(new Date());
  const isMorning = now < "11:45";
  await teacher.getByLabel("Starts at").fill(isMorning ? "00:00" : "11:59");
  await teacher.getByLabel("Ends at").fill(isMorning ? "12:00" : "23:59");
  await teacher.getByLabel("Link of the online class").fill("https://meet.example.com/abc-defg");
  await teacher.getByLabel("Repeat for this many weeks").fill("2");
  await teacher.getByRole("button", { name: "Plan class" }).click();
  await expect(teacher.getByRole("link", { name: "Loops, live" })).toHaveCount(2);
  await teacher.getByRole("link", { name: "Loops, live" }).first().click();
  await expect(teacher.getByText("Who joined (0 of 2)")).toBeVisible();
  const url = teacher.url();

  // The student finds it on the first page. The link is not in the page, and joining leads to it.
  await student.goto(`/i/${new URL(url).pathname.split("/")[2]}`);
  await expect(student.getByRole("heading", { name: "Next classes" })).toBeVisible();
  await student.getByRole("link", { name: "Loops, live" }).click();
  await expect(student.getByRole("button", { name: "Join class" })).toBeVisible();
  expect(await student.content()).not.toContain("meet.example.com");
  await student.context().route("https://meet.example.com/**", (route) => route.fulfill({ body: "The class", contentType: "text/html" }));
  await student.getByRole("button", { name: "Join class" }).click();
  await expect(student).toHaveURL("https://meet.example.com/abc-defg");
  await student.goto(url);
  await student.getByLabel("Ask a question").fill("Why does the loop stop?");
  await student.getByRole("button", { name: "Send question" }).click();
  await expect(student.getByText("Your question is sent.")).toBeVisible();
  await student.getByLabel("Your rating").selectOption("4");
  await student.getByLabel("Comment").fill("Good examples.");
  await student.getByRole("button", { name: "Send feedback" }).click();
  await expect(student.getByText("Your feedback is saved.")).toBeVisible();
  await shot(student, "1-student");

  // The teacher sees who joined, answers, and marks attendance.
  await teacher.goto(url);
  await expect(teacher.getByText("Who joined (1 of 2)")).toBeVisible();
  await expect(teacher.getByText("4 of 5 from 1 student")).toBeVisible();
  await expect(teacher.getByRole("checkbox", { name: /Rohan Student/ })).toBeChecked();
  await expect(teacher.getByRole("checkbox", { name: /Sana Student/ })).not.toBeChecked();
  await teacher.getByLabel("Your answer, for the whole batch").fill("Its condition is no longer true.");
  await teacher.getByRole("button", { name: "Save answer" }).click();
  await expect(teacher.getByText("Change answer")).toBeVisible();
  await teacher.getByRole("button", { name: "Mark ticked students present" }).click();
  await expect(teacher.getByText("1 student is marked present today.")).toBeVisible();
  await shot(teacher, "2-teacher");
  await teacher.goto(`${url}/edit`);
  await teacher.getByLabel("Link of the recording").fill("https://video.example.com/loops");
  await teacher.getByRole("button", { name: "Save changes" }).click();
  await expect(teacher.getByRole("link", { name: "Watch the recording" })).toBeVisible();
  await open(student, "Attendance");
  await expect(student.getByText("Present").first()).toBeVisible();

  // A classmate reads the answer without the name of who asked.
  await second.goto(url);
  await expect(second.getByText("Its condition is no longer true.")).toBeVisible();
  await expect(second.getByText("A classmate")).toBeVisible();
  expect(await second.content()).not.toContain("Rohan");
  await expect(second.getByRole("link", { name: "Watch the recording" })).toHaveAttribute("href", "https://video.example.com/loops");
});
