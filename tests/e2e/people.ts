import { expect, type Browser, type Page } from "@playwright/test";
import { mailLink } from "./mail";

export const PASSWORD = "correct horse battery";

/** Each person gets their own browser and address, as they would in real life. */
export async function person(browser: Browser, address: number) {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.0.0.${address}` } });
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  page.on("console", (message) => {
    if (/Content Security Policy|hydrat/i.test(message.text())) throw new Error(message.text());
  });
  return page;
}

export async function fillSignUp(page: Page, name: string, email: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await mailLink(email, /Confirm your email/));
}

export async function invite(page: Page, email: string, role: string, branch?: string) {
  await open(page, "People");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Role").selectOption(role);
  if (branch) await page.getByLabel("Branch").selectOption(branch);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${email}`)).toBeVisible();
}

export async function joinByInvitation(page: Page, name: string, email: string) {
  await page.goto(await mailLink(email, /has invited you/));
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await fillSignUp(page, name, email);
  await page.getByRole("button", { name: "Accept and join" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

/** Signs up an owner, and creates an institute with one branch. Ends on the branch list. */
export async function createInstitute(owner: Page, institute: string, email: string, branch = "Pune") {
  await owner.goto("/sign-up");
  await fillSignUp(owner, "Asha Owner", email);
  await owner.getByRole("link", { name: "Create an institute" }).click();
  await owner.getByLabel("Institute name").fill(institute);
  await owner.getByRole("button", { name: "Create institute" }).click();
  await owner.getByLabel("Branch name").fill(branch);
  await owner.getByLabel("Short code").fill(branch);
  await owner.getByRole("button", { name: "Add branch" }).click();
  await expect(owner.getByRole("heading", { name: branch })).toBeVisible();
}

/** Chooses a page from the menu, which is behind a button on a phone. */
export async function open(page: Page, name: string) {
  const button = page.getByRole("button", { name: "Menu", exact: true });
  const link = page.getByRole("navigation", { name: "Institute" }).getByRole("link", { name, exact: true });
  await button.or(link).filter({ visible: true }).first().waitFor();
  if (await button.isVisible()) await button.click();
  await link.click();
  await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();
}

export async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), page.url()).toBeLessThanOrEqual(0);
}
