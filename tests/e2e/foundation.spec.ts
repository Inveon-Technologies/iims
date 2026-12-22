import { expect, test, type Browser, type Page } from "@playwright/test";
import { mailLink } from "./mail";

const PASSWORD = "correct horse battery";

/** Each person gets their own browser and address, as they would in real life. */
async function person(browser: Browser, address: number) {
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

async function fillSignUp(page: Page, name: string, email: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await mailLink(email, /Confirm your email/));
}

async function invite(page: Page, email: string, role: string, branch?: string) {
  await page.getByRole("link", { name: "People" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Role").selectOption(role);
  if (branch) await page.getByLabel("Branch").selectOption(branch);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${email}`)).toBeVisible();
}

async function joinByInvitation(page: Page, name: string, email: string) {
  await page.goto(await mailLink(email, /has invited you/));
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await fillSignUp(page, name, email);
  await page.getByRole("button", { name: "Accept and join" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

test("an institute is set up from sign-up to its first teacher", async ({ browser }, info) => {
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.${tag}@example.com`;
  const owner = await person(browser, offset + 1);
  const admin = await person(browser, offset + 2);
  const teacher = await person(browser, offset + 3);

  // The owner signs up, then creates the institute and two branches.
  await owner.goto("/sign-up");
  await fillSignUp(owner, "Asha Owner", mail("owner"));
  await owner.getByRole("link", { name: "Create an institute" }).click();
  await owner.getByLabel("Institute name").fill(`Test Academy ${tag}`);
  await owner.getByRole("button", { name: "Create institute" }).click();
  await expect(owner.getByRole("heading", { name: "Add a branch" })).toBeVisible();

  await owner.getByLabel("Branch name").fill("Pune");
  await owner.getByLabel("Short code").fill("pune-1");
  await owner.getByLabel("Latitude").fill("18.5204");
  await owner.getByRole("button", { name: "Add branch" }).click();
  await expect(owner.getByText("Enter both latitude and longitude, or neither.")).toBeVisible();
  await expect(owner.getByLabel("Branch name")).toHaveValue("Pune");
  await owner.getByLabel("Longitude").fill("73.8567");
  await owner.getByRole("button", { name: "Add branch" }).click();
  await expect(owner.getByText("Attendance allowed within 100 metres")).toBeVisible();

  await owner.getByRole("link", { name: "Add a branch" }).click();
  await owner.getByLabel("Branch name").fill("Mumbai");
  await owner.getByLabel("Short code").fill("PUNE-1");
  await owner.getByRole("button", { name: "Add branch" }).click();
  await expect(owner.getByText("Another branch already uses this code.")).toBeVisible();
  await owner.getByLabel("Short code").fill("MUM-1");
  await owner.getByRole("button", { name: "Add branch" }).click();
  await expect(owner.getByRole("heading", { name: "Mumbai" })).toBeVisible();

  // The Pune admin joins and sees Pune only.
  await invite(owner, mail("admin"), "Branch admin", "Pune");
  await joinByInvitation(admin, "Ravi Admin", mail("admin"));
  const base = new URL(admin.url()).pathname;
  await expect(admin.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await admin.getByRole("link", { name: "Branches" }).click();
  await expect(admin.getByRole("heading", { name: "Pune" })).toBeVisible();
  await expect(admin.getByRole("heading", { name: "Mumbai" })).toHaveCount(0);
  expect((await admin.goto(`${base}/settings`))?.status()).toBe(404);
  expect((await admin.goto(`${base}/branches/new`))?.status()).toBe(404);
  await admin.goto(base);

  // The admin invites a teacher, who can open none of the management pages.
  await admin.getByRole("link", { name: "People" }).click();
  await expect(admin.getByLabel("Role").getByRole("option")).toHaveText(["Teacher", "Student"]);
  await invite(admin, mail("teacher"), "Teacher");
  await joinByInvitation(teacher, "Meera Teacher", mail("teacher"));
  for (const path of ["people", "activity", "settings"]) {
    expect((await teacher.goto(`${base}/${path}`))?.status()).toBe(404);
  }

  // The owner changes a setting, sees it all in the history, and stops the teacher's access.
  await owner.getByRole("link", { name: "Settings" }).click();
  await owner.getByLabel("Sun").check();
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByText("Settings saved.")).toBeVisible();
  await expect(owner.getByLabel("Sun")).toBeChecked();
  await owner.getByRole("link", { name: "Activity" }).click();
  await expect(owner.getByText("changed the institute's working days.")).toBeVisible();
  await expect(owner.getByText("joined as teacher.")).toBeVisible();
  await owner.getByRole("link", { name: "People" }).click();
  await owner.getByRole("button", { name: "Stop access for Meera Teacher" }).click();
  await expect(owner.getByText("Access stopped")).toBeVisible();
  expect((await teacher.goto(base))?.status()).toBe(404);
  await owner.getByRole("link", { name: "Activity" }).click();
  await expect(owner.getByText("stopped access for Meera Teacher.")).toBeVisible();

  if (process.env.SCREENSHOTS) {
    for (const path of ["", "/branches", "/people", "/activity", "/settings"]) {
      await owner.goto(base + path);
      await owner.screenshot({ path: `${process.env.SCREENSHOTS}/${tag}${path.replace("/", "-")}.png`, fullPage: true });
    }
  }
  const overflow = await owner.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a forgotten password can be replaced once, and signs out other devices", async ({ browser }, info) => {
  const offset = info.project.name === "phone" ? 100 : 0;
  const email = `reset.${info.project.name}@example.com`;
  const page = await person(browser, offset + 10);
  const other = await person(browser, offset + 11);
  await page.goto("/sign-up");
  await fillSignUp(page, "Reset Person", email);
  await expect(page.getByRole("heading", { name: "Your institutes" })).toBeVisible();

  await other.goto("/forgot-password");
  await other.getByLabel("Email").fill(email);
  await other.getByRole("button", { name: "Send link" }).click();
  await expect(other.getByText("If that email has an account")).toBeVisible();
  const link = await mailLink(email, /Reset your/);
  await other.goto(link);
  await other.getByLabel("New password").fill("a different password");
  await other.getByRole("button", { name: "Save new password" }).click();
  await expect(other.getByText("Your new password is saved.")).toBeVisible();

  await page.goto("/institutes/new");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email or password is not correct.")).toBeVisible();
  await page.getByLabel("Password").fill("a different password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Your institutes" })).toBeVisible();

  await other.goto(link);
  await expect(other.getByText("This link has expired or was already used.")).toBeVisible();
});

test("pages carry the security headers and the health check answers", async ({ request }) => {
  const page = await request.get("/sign-in");
  expect(page.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(page.headers()["x-content-type-options"]).toBe("nosniff");
  expect(await (await request.get("/api/health")).json()).toEqual({ status: "ok" });
});
