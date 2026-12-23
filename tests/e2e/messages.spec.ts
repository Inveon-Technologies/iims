import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { MAIL_DIR, mailLink } from "./mail";
import { createInstitute, expectNoOverflow, open, person } from "./people";

test("reminders are set up, sent, and shown when they fail", async ({ browser }, info) => {
  const tag = info.project.name;
  const digit = tag === "phone" ? 2 : 1;
  const email = `owner.messages.${tag}@example.com`;
  const owner = await person(browser, digit * 100 + 61);
  owner.setDefaultTimeout(10_000);
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/p5-${tag}-${name}.png`, fullPage: true });
  };
  await createInstitute(owner, `Reminder School ${tag}`, email);
  await open(owner, "Messages");
  await expect(owner.getByText("No messages yet.")).toBeVisible();
  await owner.getByRole("link", { name: "Reminder settings" }).click();

  await owner.getByLabel("3 days before").check();
  await owner.getByLabel("On the due date").check();
  await owner.getByLabel("Tell absent students").check();
  await owner.getByLabel("Time for fee reminders").fill("10:30");
  await owner.getByRole("button", { name: "Save reminders" }).click();
  await expect(owner.getByText("Reminders saved.")).toBeVisible();
  await owner.reload();
  await expect(owner.getByLabel("3 days before")).toBeChecked();
  await expect(owner.getByLabel("7 days before")).not.toBeChecked();
  await expect(owner.getByLabel("Tell absent students")).toBeChecked();
  await expect(owner.getByLabel("Time for fee reminders")).toHaveValue("10:30");

  await owner.getByRole("button", { name: "Email me a test" }).click();
  await expect(owner.getByText(`The test email to ${email} goes out within a minute.`)).toBeVisible();
  expect(await mailLink(email, /Test email from Reminder School/)).toContain("/messages/settings");
  await shot(owner, "settings");

  // The token is needed once, and never comes back to the page.
  await owner.getByLabel("Phone number ID").fill("106540352242922");
  await owner.getByRole("button", { name: "Save WhatsApp" }).click();
  await expect(owner.getByText("Enter the access token.")).toBeVisible();
  await expect(owner.getByLabel("Phone number ID")).toHaveValue("106540352242922");
  await owner.getByLabel("Access token").fill("secret-token");
  await owner.getByRole("button", { name: "Save WhatsApp" }).click();
  await expect(owner.getByText("Connected", { exact: true })).toBeVisible();
  await owner.reload();
  expect(await owner.content()).not.toContain("secret-token");

  const sendTest = async (phone: string) => {
    await owner.getByLabel("Your WhatsApp number").fill(phone);
    await owner.getByRole("button", { name: "Send a test on WhatsApp" }).click();
    await expect(owner.getByText("The test message goes out within a minute.")).toBeVisible();
  };
  await sendTest(`987654321${digit}`);
  const file = path.join(MAIL_DIR, `whatsapp-91987654321${digit}.json`);
  await expect(async () => {
    const received = JSON.parse(await readFile(file, "utf8"));
    expect(received).toMatchObject({
      path: "/106540352242922/messages", authorization: "Bearer secret-token",
      message: { messaging_product: "whatsapp", type: "template", template: { name: "iims_fee_due", language: { code: "en" } } },
    });
  }).toPass({ timeout: 10_000 });
  await owner.reload();
  await sendTest("9876500000");
  await owner.getByRole("link", { name: "Sent messages" }).click();
  await expect(owner.getByRole("link", { name: "Sent messages" })).toHaveAttribute("aria-current", "page");
  await expect(async () => {
    await owner.reload();
    await expect(owner.getByText("This number cannot receive WhatsApp messages.")).toBeVisible({ timeout: 1_000 });
    await expect(owner.getByText("Sent", { exact: true })).toHaveCount(2, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await shot(owner, "list");
  // The message can be refused again before the page shows it as waiting, so look for the second try itself.
  const refused = path.join(MAIL_DIR, "whatsapp-919876500000.json");
  const firstTry = (await stat(refused)).mtimeMs;
  await owner.getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await stat(refused)).mtimeMs, { timeout: 10_000 }).toBeGreaterThan(firstTry);

  await owner.getByRole("link", { name: "Reminder settings" }).click();
  await owner.getByRole("button", { name: "Disconnect WhatsApp" }).click();
  await expect(owner.getByText("Not connected", { exact: true })).toBeVisible();

  // Agreement to WhatsApp is recorded for each student, and is off unless ticked.
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Python" })).toBeVisible();
  await owner.goto(new URL(owner.url()).pathname.replace(/\/courses.*/, "/admissions/new"));
  await owner.getByLabel("Student name").fill("Ravi Student");
  await owner.getByLabel("Phone", { exact: true }).fill("9876543210");
  await expect(owner.getByLabel("Send them by email")).toBeChecked();
  await expect(owner.getByLabel("They agreed to WhatsApp")).not.toBeChecked();
  await owner.getByLabel("They agreed to WhatsApp").check();
  await shot(owner, "admission");
  await owner.getByRole("button", { name: "Admit student" }).click();
  await expect(owner.getByRole("heading", { name: "Ravi Student" })).toBeVisible();
  await expect(owner.getByLabel("They agreed to WhatsApp")).toBeChecked();
  await owner.getByLabel("Send them by email").uncheck();
  await owner.getByRole("button", { name: "Save details" }).click();
  await expect(owner.getByText("Details saved.")).toBeVisible();
  await expect(owner.getByLabel("Send them by email")).not.toBeChecked();
});
