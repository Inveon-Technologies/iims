import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { MAIL_DIR } from "./mail";
import { createInstitute, expectNoOverflow, fillSignUp, joinByInvitation, open, person } from "./people";

const shots = (tag: string) => async (page: Page, name: string) => {
  await expectNoOverflow(page);
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/p7-${tag}-${name}.png`, fullPage: true });
};
const PAY_PAGE = /127\.0\.0\.1:\d+\/page/;

async function admit(owner: Page, base: string, name: string, phone: string, email = "") {
  await owner.goto(`${base}/admissions/new`);
  await owner.getByLabel("Student name").fill(name);
  await owner.getByLabel("Phone", { exact: true }).fill(phone);
  await owner.getByLabel("Email", { exact: true }).fill(email);
  await owner.getByRole("button", { name: "Admit student" }).click();
}
async function addCourse(owner: Page) {
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Full Stack Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Full Stack Python" })).toBeVisible();
}

test("students pay fees online, and a parent pays by link", async ({ browser }, info) => {
  test.setTimeout(150_000); // The app asks Razorpay a minute after a link was made.
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.pay.${tag}@example.com`;
  const owner = await person(browser, offset + 81);
  const student = await person(browser, offset + 82);
  const parent = await person(browser, offset + 83);
  const shot = shots(tag);

  await createInstitute(owner, `Pay School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await addCourse(owner);
  await admit(owner, base, "Ravi Student", "9876543210", mail("ravi"));
  await owner.getByRole("link", { name: "Set the fees" }).click();
  await owner.getByLabel("Total fees (₹)").fill("30000");
  await owner.getByLabel("Number of instalments").fill("3");
  await owner.getByRole("button", { name: "Split into equal months" }).click();
  await owner.getByRole("button", { name: "Save fees" }).click();
  await expect(owner.getByText("Due today")).toBeVisible();
  const feesPage = owner.url();
  await expect(owner.getByText("Send a payment link")).toHaveCount(0);
  await joinByInvitation(student, "Ravi Student", mail("ravi"));
  await open(student, "Fees");
  await expect(student.getByText("₹30,000").first()).toBeVisible();
  await expect(student.getByText("Pay online")).toHaveCount(0);

  // Wrong keys are refused before they are saved. Test keys are only for staff.
  await open(owner, "Settings");
  await owner.getByRole("link", { name: "Online payment" }).click();
  await owner.getByLabel("Key ID").fill("rzp_test_school123");
  await owner.getByLabel("Key secret").fill("wrong");
  await owner.getByRole("button", { name: "Save keys" }).click();
  await expect(owner.getByText("Razorpay did not accept the keys.")).toBeVisible();
  await owner.getByLabel("Key secret").fill("right-secret");
  await owner.getByRole("button", { name: "Save keys" }).click();
  await expect(owner.getByText("These are test keys")).toBeVisible();
  await student.reload();
  await expect(student.getByRole("heading", { name: "My fees" })).toBeVisible();
  await expect(student.getByText("Pay online")).toHaveCount(0);
  await owner.getByLabel("Key ID").fill("rzp_live_school123");
  await owner.getByLabel("Key secret").fill("right-secret");
  await owner.getByRole("button", { name: "Save keys" }).click();
  await expect(owner.getByText("These are test keys")).toHaveCount(0);
  await shot(owner, "keys");

  // The student looks at the full amount, then pays only what is due. The first link is closed.
  await student.reload();
  await shot(student, "my-fees");
  await student.getByRole("button", { name: "Pay ₹30,000" }).click();
  await student.waitForURL(PAY_PAGE);
  const unused = student.url();
  await student.goto(`${base}/fees`);
  await student.waitForTimeout(3_100); // One link is asked about at most every 3 seconds.
  await student.getByRole("button", { name: "Pay ₹10,000" }).click();
  await student.waitForURL((url) => PAY_PAGE.test(url.href) && url.href !== unused);
  await expect(student.getByText("Pay 1000000 paise")).toBeVisible();
  await student.getByRole("button", { name: "Pay now" }).click();
  await expect(student.getByRole("heading", { name: "Payment received" })).toBeVisible();
  await shot(student, "received");
  await student.getByRole("link", { name: "Go to fees" }).click();
  await student.getByRole("link", { name: "PUNE-R0001" }).click();
  await expect(student.getByText("Online payment")).toBeVisible();
  await expect(student.getByText("₹20,000")).toBeVisible();
  await shot(student, "receipt");
  await parent.goto(unused);
  await expect(parent.getByText("cancelled")).toBeVisible();

  // Staff send a link. The parent pays without a login and closes the window, and the receipt still comes.
  await owner.goto(feesPage);
  await owner.getByRole("button", { name: "Link for ₹20,000" }).click();
  const link = await owner.getByText(PAY_PAGE).innerText();
  await shot(owner, "link");
  await parent.goto(link);
  await parent.getByRole("button", { name: "Pay and close" }).click();
  await expect(parent.getByText("Paid")).toBeVisible();
  await owner.goto(feesPage);
  await expect(owner.getByText("PUNE-R0001")).toBeVisible();
  await open(owner, "Activity");
  await expect(owner.getByText("Online payment of ₹10,000 from Ravi Student, receipt PUNE-R0001.")).toBeVisible();
  await expect(async () => {
    await owner.goto(feesPage);
    await expect(owner.getByText("PUNE-R0002")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 80_000 });
  await expect(owner.getByText("Send a payment link")).toHaveCount(0);
});

test("Inveon sets a plan, and an institute that is full chooses it", async ({ browser }, info) => {
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.plan.${tag}@example.com`;
  const staff = await person(browser, offset + 91);
  const owner = await person(browser, offset + 92);
  const shot = shots(tag);
  const school = `Plan School ${tag}`;

  await staff.goto("/sign-up");
  await fillSignUp(staff, "Inveon Staff", mail("staff"));
  await expect(staff.getByRole("heading", { name: "Your institutes" })).toBeVisible();
  expect((await staff.goto("/inveon"))?.status()).toBe(404);
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/inveon-staff.ts", "add", mail("staff")], {
    env: { ...process.env, DATABASE_OWNER_URL: readFileSync(path.join(MAIL_DIR, "database-url"), "utf8") },
  });

  await createInstitute(owner, school, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await addCourse(owner);
  await open(owner, "Subscription");
  await expect(owner.getByRole("heading", { name: "Subscription" })).toBeVisible();

  // Inveon adds a plan, and shortens this institute's trial to one student.
  await staff.goto("/");
  await staff.getByRole("link", { name: "Inveon admin" }).click();
  await staff.getByRole("link", { name: "Plans" }).click();
  const plan = `Starter ${tag}`;
  const add = staff.locator("form", { has: staff.getByRole("button", { name: "Add plan" }) });
  await add.getByLabel("Plan name").fill(plan);
  await add.getByLabel("Students allowed").fill("50");
  await add.getByLabel("Price for 1 month (₹)").fill("999");
  await add.getByLabel("Price for 12 months (₹)").fill("9990");
  await add.getByRole("button", { name: "Add plan" }).click();
  await expect(staff.getByRole("heading", { name: plan })).toBeVisible();
  await shot(staff, "plans");
  await staff.getByRole("link", { name: "Institutes" }).click();
  await staff.getByLabel("Search by name").fill(school);
  await staff.getByRole("button", { name: "Search" }).click();
  await expect(staff.getByRole("link", { name: school })).toBeVisible();
  await shot(staff, "institutes");
  await staff.getByRole("link", { name: school }).click();
  await staff.getByLabel("Students allowed").fill("1");
  await staff.getByLabel("Note").fill("Short trial");
  await staff.getByRole("button", { name: "Save subscription" }).click();
  await expect(staff.getByText("Subscription saved.")).toBeVisible();
  await shot(staff, "institute");

  // The second student does not fit. The owner buys the plan, and then they do.
  await admit(owner, base, "Asha One", "9000000001");
  await expect(owner.getByRole("heading", { name: "Asha One" })).toBeVisible();
  await admit(owner, base, "Ben Two", "9000000002");
  await expect(owner.getByText("Your plan has no room for more students.")).toBeVisible();
  await expect(owner.getByLabel("Student name")).toHaveValue("Ben Two");
  await open(owner, "Subscription");
  await expect(owner.getByText("1 of 1")).toBeVisible();
  await expect(owner.getByText("Note from Inveon: Short trial")).toBeVisible();
  await shot(owner, "choose");
  await owner.locator("section", { has: owner.getByRole("heading", { name: plan }) }).last()
    .getByRole("button", { name: "₹9,990 for 12 months" }).click();
  await owner.waitForURL(PAY_PAGE);
  await owner.getByRole("button", { name: "Pay now" }).click();
  await expect(owner.getByText(`the subscription of ${school} is active`)).toBeVisible();
  await owner.getByRole("link", { name: "Go to the subscription" }).click();
  await expect(owner.getByText("1 of 50")).toBeVisible();
  await expect(owner.getByText("Your plan")).toBeVisible();
  await shot(owner, "active");
  await admit(owner, base, "Ben Two", "9000000002");
  await expect(owner.getByRole("heading", { name: "Ben Two" })).toBeVisible();
  await owner.getByRole("button", { name: "Mark as left" }).click();
  await expect(owner.getByText("The student left on")).toBeVisible();
  await shot(owner, "left");
  await open(owner, "Activity");
  await expect(owner.getByText("Inveon Staff from Inveon support opened your subscription details.")).toBeVisible();
  await expect(owner.getByText(`changed the subscription to the plan ${plan}`)).toBeVisible();

  // Closed again, so that the other tests stay without limits.
  await staff.getByRole("link", { name: "Plans" }).click();
  await staff.getByText(`Change ${plan}`).click();
  await staff.getByRole("button", { name: "Close plan" }).first().click();
  await expect(staff.getByText("No plan is open")).toBeVisible();
});
