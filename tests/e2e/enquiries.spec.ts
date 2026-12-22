import { expect, test, type Page } from "@playwright/test";
import { mailLink } from "./mail";
import { createInstitute, expectNoOverflow, fillSignUp, open, person } from "./people";

test("an enquiry from a QR code is called, admitted and joins its batch", async ({ browser }, info) => {
  test.setTimeout(60_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.enquiry.${tag}@example.com`;
  const owner = await person(browser, offset + 41);
  const visitor = await person(browser, offset + 42);
  const student = await person(browser, offset + 43);

  await createInstitute(owner, `Enquiry School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Data Science");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Data Science" })).toBeVisible();
  await open(owner, "Batches");
  await owner.getByRole("link", { name: "Add a batch" }).click();
  await owner.getByLabel("Batch name").fill("Evening");
  await owner.getByLabel("Class starts at").fill("18:00");
  await owner.getByLabel("Class ends at").fill("19:00");
  await owner.getByRole("button", { name: "Add batch" }).click();
  await expect(owner.getByRole("heading", { name: "Evening" })).toBeVisible();

  // The owner makes a form with a link and a QR code.
  await open(owner, "Enquiries");
  await expect(owner.getByText("Nobody to call today.")).toBeVisible();
  await owner.getByRole("link", { name: "Form links" }).click();
  await owner.getByLabel("Form name").fill("Reception poster");
  await owner.getByRole("button", { name: "Create form" }).click();
  await expect(owner.getByRole("img", { name: /QR code/ }).locator("svg")).toBeVisible();
  const link = await owner.getByText(/\/enquire\/[a-z2-9]{10}$/).innerText();
  await expectNoOverflow(owner);
  if (process.env.SCREENSHOTS) await owner.screenshot({ path: `${process.env.SCREENSHOTS}/p2-${tag}-qr.png`, fullPage: true });

  // A visitor without an account scans it and makes a mistake first.
  await visitor.goto(`${link}?from=qr`);
  await visitor.getByLabel("Name").fill("Kiran Visitor");
  await visitor.getByLabel("Phone").fill("call me");
  await visitor.getByLabel("Course").selectOption("Data Science");
  await visitor.getByRole("button", { name: "Send enquiry" }).click();
  await expect(visitor.getByText("Enter a valid phone number.")).toBeVisible();
  await expect(visitor.getByLabel("Course")).toHaveValue(/.+/);
  await visitor.getByLabel("Phone").fill("+91 98765 43210");
  await expectNoOverflow(visitor);
  if (process.env.SCREENSHOTS) await visitor.screenshot({ path: `${process.env.SCREENSHOTS}/p2-${tag}-form.png`, fullPage: true });
  await visitor.getByRole("button", { name: "Send enquiry" }).click();
  await expect(visitor.getByRole("heading", { name: "Thank you" })).toBeVisible();
  expect((await visitor.goto(`${base}/enquiries`))?.url()).toContain("/sign-in");

  // The owner sees who to call, and records the call.
  await open(owner, "Overview");
  await expect(owner.getByText("1 enquiry is waiting for a call today.")).toBeVisible();
  await owner.getByRole("link", { name: "See who to call" }).click();
  await expect(owner.getByText("QR code")).toBeVisible();
  await owner.getByRole("link", { name: "Kiran Visitor" }).click();
  await owner.getByLabel("What happened?").selectOption("Asked to call later");
  await owner.getByLabel("Notes").last().fill("Call after exams");
  await owner.getByRole("button", { name: "Save call" }).click();
  await expect(owner.getByText("Choose when to call next.")).toBeVisible();
  await expect(owner.getByLabel("What happened?")).toHaveValue("call_later");
  await owner.getByLabel("Next call on").fill("2030-01-15");
  await owner.getByRole("button", { name: "Save call" }).click();
  await expect(owner.getByText("Call after exams")).toBeVisible();
  await expect(owner.getByText("Next call: 15 Jan 2030")).toBeVisible();
  await expectNoOverflow(owner);
  if (process.env.SCREENSHOTS) await owner.screenshot({ path: `${process.env.SCREENSHOTS}/p2-${tag}-enquiry.png`, fullPage: true });
  await open(owner, "Enquiries");
  await expect(owner.getByText("Nobody to call today.")).toBeVisible();
  await owner.getByRole("searchbox").fill("098765");
  await owner.getByRole("button", { name: "Search" }).click();
  await expect(owner.getByRole("link", { name: "Kiran Visitor" })).toBeVisible();

  // A walk-in with the same phone number is pointed out, and closed.
  await owner.getByRole("link", { name: "Add an enquiry" }).click();
  // The search box on the page before also has "name" and "phone" in its label.
  await expect(owner.getByRole("heading", { name: "Add an enquiry" })).toBeVisible();
  await owner.getByLabel("Name").fill("Kiran Again");
  await owner.getByLabel("Phone").fill("9876543210");
  await owner.getByRole("button", { name: "Save enquiry" }).click();
  await expect(owner.getByText("The same phone number is on")).toBeVisible();
  await owner.getByLabel("What happened?").selectOption("Not interested");
  await owner.getByRole("button", { name: "Save call" }).click();
  await expect(owner.getByText("Not joining")).toBeVisible();

  // The enquiry becomes an admission, without typing the details again.
  await owner.getByRole("link", { name: "Kiran Visitor (open)" }).click();
  await owner.getByRole("link", { name: "Admit as a student" }).click();
  await expect(owner.getByLabel("Student name")).toHaveValue("Kiran Visitor");
  await owner.getByLabel("Batch").selectOption("Data Science: Evening");
  await owner.getByRole("button", { name: "Admit student" }).click();
  await expect(owner.getByText("PUNE-0001")).toBeVisible();
  await expect(owner.getByText("Add an email below to invite the student.")).toBeVisible();
  await owner.getByLabel("Email", { exact: true }).fill(mail("kiran"));
  await owner.getByRole("button", { name: "Save details" }).click();
  await owner.getByRole("button", { name: "Send invitation" }).click();
  await expect(owner.getByText(`Invitation sent to ${mail("kiran")}`)).toBeVisible();
  await expectNoOverflow(owner);
  if (process.env.SCREENSHOTS) await owner.screenshot({ path: `${process.env.SCREENSHOTS}/p2-${tag}-admission.png`, fullPage: true });

  // The student joins and is already in the batch.
  await student.goto(await mailLink(mail("kiran"), /has invited you/));
  await student.getByRole("link", { name: "Create an account" }).click();
  await fillSignUp(student, "Kiran Visitor", mail("kiran"));
  await student.getByRole("button", { name: "Accept and join" }).click();
  await expect(student.getByRole("link", { name: "Evening" })).toBeVisible();
  expect((await student.goto(`${base}/enquiries`))?.status()).toBe(404);
  expect((await student.goto(`${base}/admissions`))?.status()).toBe(404);
  await owner.reload();
  await expect(owner.getByText("The student has joined and can sign in.")).toBeVisible();

  // Admitting the same student to a second course needs no new invitation.
  await open(owner, "Admissions");
  await owner.getByRole("link", { name: "Admit a student" }).click();
  await owner.getByLabel("Student name").fill("Kiran Visitor");
  await owner.getByLabel("Phone", { exact: true }).fill("9876543210");
  await owner.getByLabel("Email", { exact: true }).fill(mail("kiran"));
  await owner.getByRole("button", { name: "Admit student" }).click();
  await expect(owner.getByText("PUNE-0002")).toBeVisible();
  await expect(owner.getByText("The student has joined and can sign in.")).toBeVisible();

  const shots: [Page, string, string][] = [
    [owner, `${base}/enquiries?view=open`, "open"], [owner, `${base}/enquiries?view=admitted`, "enquiries"],
    [owner, `${base}/admissions`, "admissions"], [owner, `${base}/admissions/new`, "admit"],
    [owner, `${base}/enquiries/forms`, "forms"], [owner, `${base}/activity`, "activity"],
  ];
  for (const [page, url, name] of shots) {
    await page.goto(url);
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/p2-${tag}-${name}.png`, fullPage: true });
  }
  await expect(owner.getByText("called Kiran Visitor: asked to call later.")).toBeVisible();
  await expect(owner.getByText("admitted Kiran Visitor as PUNE-0001.")).toBeVisible();

  // A closed form stops working.
  await owner.goto(`${base}/enquiries/forms`);
  await owner.getByRole("link", { name: "Reception poster" }).click();
  await owner.getByRole("button", { name: "Close form" }).click();
  await expect(owner.getByRole("button", { name: "Reopen form" })).toBeVisible();
  expect((await visitor.goto(link))?.status()).toBe(404);
});
