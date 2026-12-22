import { expect, test, type Page } from "@playwright/test";
import { createInstitute, expectNoOverflow, invite, joinByInvitation, open, person } from "./people";

const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n${"% questions\n".repeat(40)}%%EOF`) });

test("an assignment is given, handed in with photos, marked and returned", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.work.${tag}@example.com`;
  const [owner, teacher, student, second] = await Promise.all([61, 62, 63, 64].map((address) => person(browser, offset + address)));
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/work-${tag}-${name}.png`, fullPage: true });
  };

  await createInstitute(owner, `Work School ${tag}`, mail("owner"));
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

  // The teacher gives an assignment with a guide and a file.
  await teacher.getByRole("link", { name: "Give an assignment" }).click();
  await teacher.getByLabel("Title").fill("Loops worksheet");
  await teacher.getByLabel("What to do").fill("Solve all five questions.\nShow your steps.");
  await teacher.getByLabel("Marking guide").fill("Four marks for each question.");
  const due = await teacher.getByLabel("Hand in by").inputValue();
  await teacher.getByLabel("Hand in by").fill("2020-01-01");
  await teacher.getByRole("button", { name: "Give assignment" }).click();
  await expect(teacher.getByText("Choose a time that is still to come.")).toBeVisible();
  await teacher.getByLabel("Hand in by").fill(due);
  await teacher.getByRole("button", { name: "Give assignment" }).click();
  await expect(teacher.getByRole("heading", { name: "Loops worksheet" })).toBeVisible();
  await expect(teacher.getByText("8:00 pm")).toBeVisible();
  const url = teacher.url();
  await teacher.getByLabel("Add files for the students").setInputFiles(pdf("प्रश्न 1.pdf"));
  await expect(teacher.getByRole("link", { name: "प्रश्न 1.pdf" })).toBeVisible();

  // The student sees it, but not the guide, and adds two photos and a file that is no photo.
  const base = `/i/${new URL(url).pathname.split("/")[2]}`;
  await student.goto(base);
  await expect(student.getByText("You have 1 assignment to hand in.")).toBeVisible();
  await student.getByRole("link", { name: "See what to do" }).click();
  await student.getByRole("link", { name: "Loops worksheet" }).click();
  await expect(student.getByText("Show your steps.")).toBeVisible();
  await expect(student.getByText("Four marks for each question.")).toHaveCount(0);
  // The name is read from the answer, because a saved file loses it on a system without Hindi letters.
  const question = await student.request.get((await student.getByRole("link", { name: "प्रश्न 1.pdf" }).getAttribute("href"))!);
  expect(decodeURIComponent(question.headers()["content-disposition"])).toBe("attachment; filename*=UTF-8''प्रश्न 1.pdf");
  await student.getByRole("button", { name: "Hand in" }).click();
  await expect(student.getByText("Add a photo or a PDF, or write an answer.")).toBeVisible();
  const photo = await student.screenshot();
  await student.getByLabel("Add photos of your pages, or a PDF").setInputFiles([
    { name: "page-1.png", mimeType: "image/png", buffer: photo },
    { name: "page-2.png", mimeType: "image/png", buffer: photo },
    { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture") },
  ]);
  await expect(student.getByText("broken.png: This is not a photo or a PDF that can be opened here.")).toBeVisible();
  await expect(student.getByRole("link", { name: "page-2.jpg" })).toBeVisible();
  const photoUrl = (await student.getByRole("link", { name: "page-1.jpg" }).getAttribute("href"))!;
  await student.getByRole("button", { name: "Remove page-2.jpg" }).click();
  await expect(student.getByRole("link", { name: "page-2.jpg" })).toHaveCount(0);

  // Until it is handed in, the teacher cannot open the photo. Another student never can.
  const status = async (page: Page, address: string) => (await page.request.get(address)).status();
  expect(await status(teacher, photoUrl)).toBe(404);
  await student.getByLabel("Answer or note for your teacher").fill("Question 5 was hard.");
  await shot(student, "student-open");
  await student.getByRole("button", { name: "Hand in" }).click();
  await expect(student.getByText(/^Handed in on/)).toBeVisible();
  expect(await status(teacher, photoUrl)).toBe(200);
  expect(await status(second, photoUrl)).toBe(404);
  expect(await status(second, `${url}/students/${crypto.randomUUID()}`)).toBe(404);
  const foreign = await student.request.post(`${url}/files?name=x.pdf`, {
    headers: { Origin: "https://evil.example", "Content-Type": "application/pdf" }, data: pdf("x").buffer,
  });
  expect(foreign.status()).toBe(403);

  // The student takes it back, changes it and hands it in again. The other student hands in a text.
  await student.getByRole("button", { name: "Take your work back to change it" }).click();
  await student.getByLabel("Answer or note for your teacher").fill("Question 5 is done now.");
  await student.getByRole("button", { name: "Hand in" }).click();
  await expect(student.getByText("Question 5 is done now.")).toBeVisible();
  await second.goto(url);
  await second.getByLabel("Answer or note for your teacher").fill("My answers: 1, 2, 3, 4, 5");
  await second.getByRole("button", { name: "Hand in" }).click();
  await expect(second.getByText(/^Handed in on/)).toBeVisible();

  // The teacher marks the first, and the next one opens with an empty form.
  await teacher.goto(base);
  await expect(teacher.getByText("1 assignment has work waiting for marks.")).toBeVisible();
  await teacher.getByRole("link", { name: "Mark the work" }).click();
  await expect(teacher.getByText("2 to mark")).toBeVisible();
  await shot(teacher, "list");
  await teacher.getByRole("link", { name: "Loops worksheet" }).click();
  await shot(teacher, "teacher");
  await teacher.getByRole("link", { name: "Rohan Student" }).click();
  await expect(teacher.getByRole("img", { name: "page-1.jpg" })).toBeVisible();
  await expect(teacher.getByText("Four marks for each question.")).toBeVisible();
  await shot(teacher, "marking");
  await teacher.getByLabel("Marks out of 20").fill("17.5");
  await teacher.getByLabel("Comments for the student").fill("Good work.");
  await teacher.getByRole("button", { name: "Return with marks" }).click();
  await expect(teacher.getByRole("heading", { name: "Sana Student" })).toBeVisible();
  await expect(teacher.getByLabel("Marks out of 20")).toHaveValue("");
  await teacher.getByText("Ask for it again").click();
  await teacher.getByLabel("What to change").fill("Please show your steps.");
  await teacher.getByRole("button", { name: "Send back without marks" }).click();
  await expect(teacher.getByText("0 to mark, 1 of 2 marked")).toBeVisible();

  await student.reload();
  await expect(student.getByText("17.5 of 20 marks").first()).toBeVisible();
  await expect(student.getByText("Good work.")).toBeVisible();
  await expect(student.getByLabel("Answer or note for your teacher")).toHaveCount(0);
  await shot(student, "student-returned");
  await second.reload();
  await expect(second.getByText("Your teacher asked for this again")).toBeVisible();
  await expect(second.getByLabel("Answer or note for your teacher")).toHaveValue("My answers: 1, 2, 3, 4, 5");
  await second.getByRole("button", { name: "Hand in" }).click();
  await expect(second.getByText(/^Handed in on/)).toBeVisible();

  // The highest marks are fixed once someone has marks. Removing hides it from students.
  await teacher.getByRole("link", { name: "Edit assignment" }).click();
  await expect(teacher.getByLabel("Marking guide")).toHaveValue("Four marks for each question.");
  await teacher.getByLabel("Highest marks").fill("10");
  await teacher.getByRole("button", { name: "Save assignment" }).click();
  await expect(teacher.getByText("Some students already have marks, so this cannot change.")).toBeVisible();
  await teacher.getByLabel("Highest marks").fill("20");
  await teacher.getByLabel("Title").fill("Loops worksheet 1");
  await teacher.getByRole("button", { name: "Save assignment" }).click();
  await expect(teacher.getByRole("heading", { name: "Loops worksheet 1" })).toBeVisible();
  await student.goto(batchUrl);
  await expect(student.getByRole("link", { name: "Loops worksheet 1" })).toBeVisible();
  await expect(student.getByText("17.5 of 20 marks")).toBeVisible();
  await shot(student, "batch");
  expect((await student.goto(`${url}/edit`))?.status()).toBe(404);
  await teacher.goto(`${url}/edit`);
  await teacher.getByRole("button", { name: "Remove assignment" }).click();
  await expect(teacher.getByRole("button", { name: "Bring back" })).toBeVisible();
  expect((await student.goto(url))?.status()).toBe(404);
  await open(owner, "Activity");
  await expect(owner.getByText("gave the assignment Loops worksheet.")).toBeVisible();
  await expect(owner.getByText("removed the assignment Loops worksheet 1.")).toBeVisible();
});
