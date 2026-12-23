import { expect, test, type Page } from "@playwright/test";
import { mailLink } from "./mail";
import { createInstitute, expectNoOverflow, fillSignUp, open, person } from "./people";

test("fees are set, paid in instalments, corrected and reported", async ({ browser }, info) => {
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.fees.${tag}@example.com`;
  const owner = await person(browser, offset + 51);
  const student = await person(browser, offset + 52);
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/p3-${tag}-${name}.png`, fullPage: true });
  };

  await createInstitute(owner, `Fee School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Full Stack Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Full Stack Python" })).toBeVisible();
  await owner.goto(`${base}/admissions/new`);
  await owner.getByLabel("Student name").fill("Ravi Student");
  await owner.getByLabel("Phone", { exact: true }).fill("9876543210");
  await owner.getByLabel("Email", { exact: true }).fill(mail("ravi"));
  await owner.getByRole("button", { name: "Admit student" }).click();

  // A wrong plan is refused and keeps what was typed.
  await owner.getByRole("link", { name: "Set the fees" }).click();
  await owner.getByLabel("Total fees (₹)").fill("30,000");
  await owner.getByLabel("Discount (₹)").fill("3000");
  await owner.getByLabel("Number of instalments").fill("3");
  await owner.getByRole("button", { name: "Split into equal months" }).click();
  await expect(owner.getByLabel("Amount of instalment 3")).toHaveValue("9000");
  await owner.getByLabel("Amount of instalment 3").fill("8000");
  await expect(owner.getByText("₹1,000 is not in an instalment yet.")).toBeVisible();
  await owner.getByRole("button", { name: "Save fees" }).click();
  await expect(owner.getByText("Say why there is a discount.")).toBeVisible();
  await expect(owner.getByText("The instalments must add up to ₹27,000.")).toBeVisible();
  await expect(owner.getByLabel("Total fees (₹)")).toHaveValue("30,000");
  await shot(owner, "plan");
  await owner.getByLabel("Amount of instalment 3").fill("9000");
  await owner.getByLabel("Reason for the discount").fill("Early admission");
  await owner.getByRole("button", { name: "Save fees" }).click();
  await expect(owner.getByText("Due today")).toBeVisible();

  // Too much is refused. A UPI payment needs its reference.
  await owner.getByLabel("Amount (₹)").fill("27001");
  await owner.getByRole("button", { name: "Record and make receipt" }).click();
  await expect(owner.getByText("This is more than the student still owes.")).toBeVisible();
  await owner.getByLabel("Amount (₹)").fill("10000");
  await owner.getByLabel("Paid by").selectOption("UPI");
  await owner.getByRole("button", { name: "Record and make receipt" }).click();
  await expect(owner.getByText("Enter the reference or cheque number.")).toBeVisible();
  await owner.getByLabel("Reference").fill("UPI412345");
  await owner.getByRole("button", { name: "Record and make receipt" }).click();
  await expect(owner.getByText("PUNE-R0001")).toBeVisible();
  await expect(owner.getByText("₹17,000")).toBeVisible();
  await shot(owner, "receipt");
  const receipt = owner.url();
  if (process.env.SCREENSHOTS && tag === "desktop") {
    await owner.pdf({ path: `${process.env.SCREENSHOTS}/p3-receipt.pdf`, format: "A4" });
  }

  // A second receipt is cancelled, and the money is owed again.
  await owner.getByRole("link", { name: "All fees of this student" }).click();
  await expect(owner.getByLabel("Amount (₹)")).toHaveValue("8000");
  await owner.getByRole("button", { name: "Record and make receipt" }).click();
  await expect(owner.getByText("PUNE-R0002")).toBeVisible();
  await owner.getByText("Cancel this receipt").click();
  await owner.getByLabel("Reason").last().fill("Wrong student");
  await owner.getByRole("button", { name: "Cancel receipt" }).click();
  await expect(owner.getByText("This receipt was cancelled. Reason: Wrong student")).toBeVisible();
  await owner.getByRole("link", { name: "All fees of this student" }).click();
  await expect(owner.getByText("₹17,000", { exact: true })).toBeVisible();
  await shot(owner, "student");

  // Fees cannot drop below what is paid.
  await owner.getByText("Change the fees").click();
  await owner.getByLabel("Total fees (₹)").fill("8000");
  await owner.getByLabel("Discount (₹)").fill("");
  await owner.getByLabel("Number of instalments").fill("1");
  await owner.getByRole("button", { name: "Split into equal months" }).click();
  await owner.getByRole("button", { name: "Save fees" }).click();
  await expect(owner.getByText("The student has already paid more than this.")).toBeVisible();

  // Lists and the report.
  await open(owner, "Fees");
  await expect(owner.getByText("Nobody has to pay here.")).toBeVisible();
  await owner.getByLabel("Show").selectOption("Any balance");
  await owner.getByRole("button", { name: "Show" }).click();
  await expect(owner.getByRole("link", { name: "Ravi Student" })).toBeVisible();
  await expect(owner.getByText("from 1 student")).toBeVisible();
  await shot(owner, "due");
  await owner.getByRole("link", { name: "Collection report" }).click();
  await expect(owner.getByRole("row", { name: /^Month/ })).toContainText("₹10,000");
  await shot(owner, "report");
  await owner.getByRole("row").nth(1).getByRole("link").click();
  await expect(owner.getByRole("link", { name: "PUNE-R0002" })).toBeVisible();
  await shot(owner, "receipts");
  await open(owner, "Activity");
  await expect(owner.getByText("took ₹10,000 from Ravi Student, receipt PUNE-R0001.")).toBeVisible();
  await expect(owner.getByText("cancelled a receipt of Ravi Student. Reason: Wrong student")).toBeVisible();

  // The student sees their own fees and receipts, and nothing to change.
  await student.goto(await mailLink(mail("ravi"), /has invited you/));
  await student.getByRole("link", { name: "Create an account" }).click();
  await fillSignUp(student, "Ravi Student", mail("ravi"));
  await student.getByRole("button", { name: "Accept and join" }).click();
  await open(student, "Fees");
  await expect(student.getByText("₹17,000", { exact: true })).toBeVisible();
  await shot(student, "own");
  await student.goto(receipt);
  await expect(student.getByText("PUNE-R0001")).toBeVisible();
  await expect(student.getByText("Cancel this receipt")).toHaveCount(0);
  for (const path of ["fees/receipts", "fees/report"]) {
    expect((await student.goto(`${base}/${path}`))?.status()).toBe(404);
  }
});
