import { expect, test, type Page } from "@playwright/test";
import { createInstitute, invite, joinByInvitation, open, person, pictures } from "./people";

async function takeFees(page: Page, base: string, name: string, total: string) {
  await page.goto(`${base}/admissions/new`);
  await page.getByLabel("Student name").fill(name);
  await page.getByLabel("Phone", { exact: true }).fill("9876543210");
  await page.getByRole("button", { name: "Admit student" }).click();
  await page.getByRole("link", { name: "Set the fees" }).click();
  await page.getByLabel("Total fees (₹)").fill(total);
  await page.getByRole("button", { name: "Split into equal months" }).click();
  await page.getByRole("button", { name: "Save fees" }).click();
  await expect(page.getByRole("button", { name: "Record and make receipt" })).toBeVisible();
  return page.url();
}
const main = (page: Page) => page.getByRole("main");

test("a team member takes fees with GST, and gives money back by hand and online", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.team.${tag}@example.com`;
  const [owner, clerk, parent] = await Promise.all([12, 13, 14].map((address) => person(browser, offset + address)));
  const shot = pictures("team", tag);

  await createInstitute(owner, `Team School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Full Stack Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Full Stack Python" })).toBeVisible();

  // The clerk gets admissions and fees, and nothing else.
  await open(owner, "People");
  await owner.getByLabel("Email").fill(mail("clerk"));
  await owner.getByLabel("Role").selectOption("team");
  await owner.getByRole("button", { name: "Send invitation" }).click();
  await expect(owner.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
  await owner.getByRole("checkbox", { name: /^Admissions/ }).check();
  await owner.getByRole("checkbox", { name: /^Fees/ }).check();
  await shot(owner, "1-invite");
  await owner.getByRole("button", { name: "Send invitation" }).click();
  await expect(owner.getByText(`Invitation sent to ${mail("clerk")}`)).toBeVisible();
  await joinByInvitation(clerk, "Kiran Clerk", mail("clerk"));
  await shot(clerk, "2-overview");
  for (const closed of ["enquiries", "settings", "reports", "salaries/pay"]) {
    expect((await clerk.goto(`${base}/${closed}`))!.status(), closed).toBe(404);
  }

  // The owner adds a logo, a GST number and Razorpay keys.
  await open(owner, "Settings");
  await owner.getByLabel("Add a logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await parent.screenshot() });
  await expect(owner.getByLabel("Change the logo")).toBeVisible();
  await shot(owner, "3-logo");
  await owner.getByRole("link", { name: "GST" }).click();
  await owner.getByLabel("Show GST on new receipts").check();
  await owner.getByLabel("GST number of Pune").fill("27AAPFU0939F1Z");
  await owner.getByRole("button", { name: "Save GST" }).click();
  await expect(owner.getByLabel("GST number of Pune")).toHaveAttribute("aria-invalid", "true");
  await owner.getByLabel("GST number of Pune").fill("27AAPFU0939F1ZV");
  await owner.getByRole("button", { name: "Save GST" }).click();
  await expect(owner.getByText(/saved/i)).toBeVisible();
  await shot(owner, "4-gst");
  await owner.getByRole("link", { name: "Online payment" }).click();
  await owner.getByLabel("Key ID").fill("rzp_live_team123");
  await owner.getByLabel("Key secret").fill("right-secret");
  await owner.getByRole("button", { name: "Save keys" }).click();
  await expect(owner.getByText(/saved|connected/i).first()).toBeVisible();

  // ₹1,180 in cash holds ₹180 of GST. Part of it goes back, and the fees become less.
  const cash = await takeFees(clerk, base, "Ravi Student", "1180");
  await clerk.getByRole("button", { name: "Record and make receipt" }).click();
  await expect(clerk.getByRole("heading", { name: "Tax invoice and receipt" })).toBeVisible();
  await expect(clerk.getByRole("row", { name: "Value before tax ₹1,000" })).toBeVisible();
  await expect(clerk.getByRole("row", { name: "CGST 9% ₹90" })).toBeVisible();
  await shot(clerk, "5-receipt");
  await clerk.getByText("Give money back", { exact: true }).first().click();
  await clerk.getByLabel("Amount to give back (₹)").fill("1200");
  await clerk.getByLabel("Reason", { exact: true }).first().fill("Leaves early");
  await clerk.getByRole("button", { name: "Give money back" }).click();
  await expect(clerk.getByText("This is more than what is left of this receipt.")).toBeVisible();
  await expect(clerk.getByRole("heading", { name: "Credit note" })).toHaveCount(0);
  await clerk.getByLabel("Amount to give back (₹)").fill("590");
  await shot(clerk, "6-give-back");
  await clerk.getByRole("button", { name: "Give money back" }).click();
  await expect(clerk.getByRole("heading", { name: "Credit note" })).toBeVisible();
  await expect(clerk.getByRole("row", { name: "Value before tax ₹500" })).toBeVisible();
  await shot(clerk, "7-credit-note");
  await clerk.goto(cash);
  await expect(main(clerk).getByText("₹590").first()).toBeVisible();

  // An online payment goes back online. Razorpay refuses at first, and the second try works.
  const online = await takeFees(clerk, base, "Asha Online", "777");
  await clerk.getByRole("button", { name: "Link for ₹777" }).click();
  await parent.goto(await clerk.getByText(/127\.0\.0\.1:\d+\/page/).innerText());
  await parent.getByRole("button", { name: "Pay now" }).click();
  await expect(parent.getByRole("heading", { name: "Payment received" })).toBeVisible();
  await clerk.goto(online);
  await clerk.getByRole("link", { name: /PUNE-R0002/ }).click();
  await expect(clerk.getByRole("heading", { name: "Tax invoice and receipt" })).toBeVisible();
  await clerk.getByText("Give money back", { exact: true }).first().click();
  await expect(clerk.getByLabel("Online, to where it was paid from")).toBeChecked();
  await clerk.getByLabel("Reason", { exact: true }).first().fill("Paid twice");
  await clerk.getByRole("button", { name: "Give money back" }).click();
  await expect(clerk.getByText(/does not have enough balance/)).toBeVisible();
  await shot(clerk, "8-refused");
  await clerk.getByRole("button", { name: "Send it online again" }).click();
  await expect(clerk.getByText(/does not have enough balance/)).toHaveCount(0);
  await expect(clerk.getByText(/rfnd_\d+/)).toBeVisible();
  await clerk.goto(`${base}/fees/refunds`);
  await expect(clerk.getByText("Asha Online")).toBeVisible();
  await shot(clerk, "9-refunds");
});

test("pay by class and share of fees, leave and an advance make one salary", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.pay2.${tag}@example.com`;
  const [owner, teacher] = await Promise.all([15, 16].map((address) => person(browser, offset + address)));
  const shot = pictures("pay2", tag);

  await createInstitute(owner, `Rates School ${tag}`, mail("owner"));
  await invite(owner, mail("teacher"), "Teacher", "Pune");
  await joinByInvitation(teacher, "Meera Teacher", mail("teacher"));

  await open(owner, "Salaries");
  await owner.getByRole("link", { name: "Enter the pay" }).click();
  await owner.getByRole("link", { name: "Set the salary of Meera Teacher" }).click();
  await owner.getByLabel("Monthly salary (₹)").fill("31000");
  await owner.getByLabel("For each class (₹)").fill("250");
  await owner.getByLabel("Share of fees (%)").fill("120");
  await owner.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByLabel("Share of fees (%)")).toHaveAttribute("aria-invalid", "true");
  await owner.getByLabel("Share of fees (%)").fill("10");
  await shot(owner, "1-rates");
  await owner.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByText(/₹31,000.*₹250.*10%/)).toBeVisible();

  // An advance is taken back from the next salaries.
  await owner.getByRole("link", { name: "Advances" }).click();
  await owner.getByLabel("Amount (₹)").fill("5000");
  await owner.getByLabel("Take back each month (₹)").fill("2000");
  await owner.getByLabel("Paid by").selectOption("cash");
  await owner.getByRole("button", { name: "Record advance" }).click();
  await expect(owner.getByText("₹5,000 of ₹5,000")).toBeVisible();
  await shot(owner, "2-advances");

  // The teacher asks for a day of leave, and the owner allows it without pay.
  await open(teacher, "Attendance");
  await teacher.getByLabel("Reason for the leave").fill("Family function");
  await teacher.getByRole("button", { name: "Ask for leave" }).click();
  await expect(teacher.getByText("Family function")).toBeVisible();
  await shot(teacher, "3-leave");
  await open(owner, "Attendance");
  await owner.getByRole("button", { name: /Approve the leave of Meera Teacher without pay/ }).click();
  await expect(owner.getByText("Without pay").or(owner.getByText("Unpaid")).first()).toBeVisible();

  await open(owner, "Salaries");
  await owner.getByRole("button", { name: "Prepare salaries" }).click();
  await owner.getByRole("link", { name: "Meera Teacher" }).click();
  await expect(owner.getByText("Monthly salary", { exact: false }).first()).toBeVisible();
  await expect(main(owner).getByText(/advance/i).or(main(owner).locator('input[value*="dvance"]')).first()).toBeVisible();
  await shot(owner, "4-check");
  await owner.getByLabel("Pay now (₹)").fill("20000");
  await owner.getByLabel("Reference or cheque number").fill("UTR 7788");
  await owner.getByRole("button", { name: "Mark as paid" }).click();
  await expect(owner.getByRole("heading", { name: "Salary slip" })).toBeVisible();
  await expect(owner.getByText("Left for the next salary")).toBeVisible();
  await shot(owner, "5-slip");
  await open(teacher, "Salaries");
  await expect(teacher.getByText("₹20,000").first()).toBeVisible();
});
