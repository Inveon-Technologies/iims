import { expect, test, type Page } from "@playwright/test";
import { createInstitute, expectNoOverflow, invite, joinByInvitation, open, person } from "./people";

test("a student follows their marks and points, and gets a certificate that anyone can check", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.grow.${tag}@example.com`;
  const [owner, teacher, student, visitor] = await Promise.all([91, 92, 93, 94].map((address) => person(browser, offset + address)));
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/grow-${tag}-${name}.png`, fullPage: true });
  };

  await createInstitute(owner, `Growth School ${tag}`, mail("owner"));
  for (const [page, name, role] of [[teacher, "Meera", "Teacher"], [student, "Rohan", "Student"]] as const) {
    await invite(owner, mail(name.toLowerCase()), role);
    await joinByInvitation(page, `${name} ${role}`, mail(name.toLowerCase()));
  }
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Full Stack Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Full Stack Python", exact: true })).toBeVisible();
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
  await owner.getByRole("button", { name: "Add students" }).click();
  await expect(owner.getByRole("heading", { name: "Students (1)" })).toBeVisible();
  await open(student, "Progress");
  await expect(student.getByText("Marks show here once they are given and released.")).toBeVisible();

  // Three exams on paper: 40, 30 and 50 of 50. The last one is not released.
  for (const [name, day, marks] of [["Unit test 1", "2026-05-10", "30"], ["Unit test 2", "2026-06-10", "40"], ["Hidden test", "2026-07-10", "50"]]) {
    await teacher.goto(`${batchUrl}/quizzes/new?mode=paper`);
    await teacher.getByLabel("Title").fill(name);
    await teacher.getByLabel("Exam day").fill(day);
    await teacher.getByLabel("Highest marks").fill("50");
    await teacher.getByRole("button", { name: "Save exam" }).click();
    await teacher.getByLabel("Rohan Student").fill(marks);
    await teacher.getByRole("button", { name: "Save marks" }).click();
    await expect(teacher.getByText("Marks saved for 1 student.")).toBeVisible();
    if (name === "Hidden test") continue;
    await teacher.getByRole("button", { name: "Release results" }).click();
    await expect(teacher.getByText("Results are out")).toBeVisible();
  }
  // An assignment handed in on time, with 8 of 10 marks.
  await teacher.goto(`${batchUrl}/assignments/new`);
  await teacher.getByLabel("Title").fill("Loops worksheet");
  await teacher.getByLabel("Highest marks").fill("10");
  await teacher.getByRole("button", { name: "Give assignment" }).click();
  await expect(teacher.getByRole("heading", { name: "Loops worksheet" })).toBeVisible();
  await student.goto(teacher.url());
  await student.getByLabel("Answer or note for your teacher").fill("Done.");
  await student.getByRole("button", { name: "Hand in" }).click();
  await expect(student.getByText("Handed in on")).toBeVisible();
  await teacher.reload();
  await teacher.getByRole("link", { name: "Rohan Student" }).click();
  await teacher.getByLabel("Marks out of 10").fill("8");
  await teacher.getByRole("button", { name: "Return with marks" }).click();
  await expect(teacher.getByText("8 of 10 marks")).toBeVisible();

  // 12 and 16 for the exams, and 10 and 8 for the assignment. The hidden exam does not count.
  const figure = (page: Page, label: string) => page.locator("dl section").filter({ hasText: label });
  await open(student, "Progress");
  await expect(figure(student, "Points")).toContainText("46");
  await expect(figure(student, "Average marks")).toContainText("73%");
  await expect(student.getByRole("heading", { name: "Average marks each month" })).toBeVisible();
  await expect(student.getByText("Hidden test")).toHaveCount(0);
  await student.getByText("What earns points").click();
  await shot(student, "1-progress");
  await teacher.goto(batchUrl);
  await teacher.getByRole("link", { name: "Rohan Student" }).click();
  await expect(figure(teacher, "Points")).toContainText("46");
  await expect(teacher.getByText("Hidden test")).toHaveCount(0);

  // The owner gives a certificate. Teachers cannot.
  expect((await teacher.goto(`${batchUrl}/certificates`))!.status()).toBe(404);
  await owner.goto(batchUrl);
  await owner.getByRole("link", { name: "Certificates" }).click();
  await owner.getByRole("checkbox", { name: "Rohan Student" }).check();
  await owner.getByRole("button", { name: "Give certificates" }).click();
  await expect(owner.getByText("Everyone in this batch has a certificate.")).toBeVisible();
  await shot(owner, "2-certificates");
  await student.reload();
  await student.getByRole("link", { name: "Full Stack Python", exact: true }).click();
  await expect(student.getByRole("heading", { name: "Certificate of completion" })).toBeVisible();
  await visitor.goto(student.url());
  await expect(visitor.getByText("This certificate is valid.")).toBeVisible();
  await expect(visitor.getByText("Rohan Student")).toBeVisible();
  await shot(visitor, "3-certificate");
  // Printed, it fills one page and no more.
  const pdf = await visitor.pdf({ path: process.env.SCREENSHOTS && `${process.env.SCREENSHOTS}/certificate.pdf`, preferCSSPageSize: true, printBackground: true });
  expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(1);

  await owner.getByText("Cancel", { exact: true }).click();
  await owner.getByRole("button", { name: "Cancel the certificate of Rohan Student" }).click();
  await expect(owner.getByText("Cancelled")).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByText("It is not valid.")).toBeVisible();
  expect((await visitor.goto("/certificate/C-00001"))!.status()).toBe(404);
});
