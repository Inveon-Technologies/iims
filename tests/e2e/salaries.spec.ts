import { expect, test, type Page } from "@playwright/test";
import { createInstitute, expectNoOverflow, invite, joinByInvitation, open, person } from "./people";

test("a salary is split between branches, checked, paid and shown on a slip", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.salary.${tag}@example.com`;
  const [owner, admin, teacher] = await Promise.all([31, 32, 33].map((address) => person(browser, offset + address)));
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/salary-${tag}-${name}.png`, fullPage: true });
  };

  await createInstitute(owner, `Salary School ${tag}`, mail("owner"));
  await open(owner, "Branches");
  await owner.getByRole("link", { name: "Add a branch" }).click();
  await owner.getByLabel("Branch name").fill("Mumbai");
  await owner.getByLabel("Short code").fill("Mumbai");
  await owner.getByRole("button", { name: "Add branch" }).click();
  await expect(owner.getByRole("heading", { name: "Mumbai" })).toBeVisible();
  await invite(owner, mail("teacher"), "Teacher", "Pune");
  await joinByInvitation(teacher, "Meera Teacher", mail("teacher"));
  await invite(owner, mail("admin"), "Branch admin", "Mumbai");
  await joinByInvitation(admin, "Arun Admin", mail("admin"));

  // The owner sets the pay and divides it.
  await open(owner, "Salaries");
  await owner.getByRole("link", { name: "Enter the pay" }).click();
  await owner.getByRole("link", { name: "Set the salary of Meera Teacher" }).click();
  await owner.getByLabel("Monthly salary (₹)").fill("30,000");
  await owner.getByLabel("Pune (%)").fill("60");
  await owner.getByLabel("Mumbai (%)").fill("30");
  await owner.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByText("The percentages must add up to 100.")).toBeVisible();
  await owner.getByLabel("Mumbai (%)").fill("40");
  await shot(owner, "split");
  await owner.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByText("Shared: Mumbai 40%, Pune 60%")).toBeVisible();

  // The salary of the month is prepared, changed and paid.
  await owner.getByRole("link", { name: "Month by month" }).click();
  await owner.getByRole("button", { name: "Prepare salaries" }).click();
  await owner.getByRole("link", { name: "Meera Teacher" }).click();
  await owner.getByRole("button", { name: "Add money" }).click();
  await owner.getByLabel("Add", { exact: true }).fill("Extra classes");
  await owner.getByLabel("Amount 1 in rupees").fill("2000");
  await owner.getByRole("button", { name: "Take money away" }).click();
  await owner.getByLabel("Take away", { exact: true }).fill("Leave");
  await owner.getByLabel("Amount 2 in rupees").fill("1000");
  await owner.getByRole("button", { name: "Save changes" }).click();
  await expect(owner.getByRole("heading", { name: "Pay ₹31,000" })).toBeVisible();
  await owner.getByLabel("Reference or cheque number").fill("UTR 4455");
  await shot(owner, "check");
  // The teacher sees nothing before it is paid.
  await open(teacher, "Salaries");
  await expect(teacher.getByText("Your salary slips appear here when your salary is paid.")).toBeVisible();
  await owner.getByRole("button", { name: "Mark as paid" }).click();
  await expect(owner.getByRole("heading", { name: "Salary slip" })).toBeVisible();
  await expect(owner.getByText("PUNE-S0001")).toBeVisible();
  await expect(owner.getByText("₹18,600")).toBeVisible();
  await shot(owner, "slip");
  const slip = owner.url();

  await teacher.reload();
  await teacher.getByRole("link", { name: /20\d\d$/ }).click();
  await expect(teacher.getByText("Extra classes")).toBeVisible();
  await expect(teacher.getByText("Shared between branches")).toHaveCount(0);
  await expect(teacher.getByText("Cancel this slip")).toHaveCount(0);
  await shot(teacher, "teacher");

  // The other branch sees its part of the cost, but not the slip.
  await open(admin, "Salaries");
  await expect(admin.getByText("₹12,400").first()).toBeVisible();
  expect((await admin.goto(slip))?.status()).toBe(404);

  // A wrong slip is cancelled and stays readable.
  await owner.getByText("Cancel this slip").click();
  await owner.getByLabel("Reason").fill("Wrong amount");
  await owner.getByRole("button", { name: "Cancel slip" }).click();
  await expect(owner.getByText("This slip was cancelled. Reason: Wrong amount")).toBeVisible();
  await owner.getByRole("link", { name: "All salaries" }).click();
  await expect(owner.getByRole("button", { name: "Prepare salaries" })).toBeVisible();
  await shot(owner, "months");
});
