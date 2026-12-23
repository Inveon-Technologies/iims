import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { MAIL_DIR } from "./mail";
import { createInstitute, expectNoOverflow, fillSignUp, invite, joinByInvitation, open, PASSWORD, person } from "./people";

/** Stands in for our phone app: its name, and what it offers to the pages. mobile/ has the real one. */
async function asApp(page: Page, tag: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const id = `app:${randomUUID()}`;
  await page.exposeFunction("signInApp", (challenge: string, key?: string) => {
    if (key && key !== id) throw new Error("Another key");
    return {
      id, publicKey: key ? undefined : publicKey.export({ format: "jwk" }).x,
      signature: sign(null, Buffer.from(`iims:${challenge}`), privateKey).toString("base64url"),
    };
  });
  await page.addInitScript((token) => {
    const state = () => ({ permission: localStorage.getItem("allowed") ? "granted" : "undetermined", token: localStorage.getItem("allowed") ? token : undefined });
    Object.assign(window, {
      InveonApp: {
        platform: "android",
        scan: async () => localStorage.setItem("scanned", "yes"),
        fingerprint: ({ challenge, key }: { challenge: string; key?: string }) =>
          (window as unknown as { signInApp: (...sent: unknown[]) => Promise<unknown> }).signInApp(challenge, key),
        notifications: async ({ ask }: { ask: boolean }) => {
          if (ask) localStorage.setItem("allowed", "yes");
          return state();
        },
        print: async (html: string) => localStorage.setItem("printed", html),
        openSettings: async () => {},
      },
    });
  }, `ExponentPushToken[${tag}]`);
  const session = await page.context().newCDPSession(page);
  await session.send("Network.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/140 IIMS/1.0 (android)" });
}

/** How many people get notifications on this phone. */
async function savedPhones(tag: string) {
  const client = new Client({ connectionString: await readFile(path.join(MAIL_DIR, "database-url"), "utf8") });
  await client.connect();
  const { rowCount } = await client.query("select 1 from push_devices where token = $1", [`ExponentPushToken[${tag}]`]);
  await client.end();
  return rowCount;
}

test("the phone app signs in, scans with a fingerprint, gets notifications and deletes the account", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.app.${tag}@example.com`;
  const [owner, app] = await Promise.all([91, 92].map((address) => person(browser, offset + address)));
  for (const page of [owner, app]) page.setDefaultTimeout(10_000);

  await createInstitute(owner, `App School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await invite(owner, mail("tara"), "teacher");

  await asApp(app, tag);
  await app.goto("/");
  await expect(app).toHaveURL(/\/sign-in/);
  await joinByInvitation(app, "Tara Teacher", mail("tara"));
  await app.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(app.getByRole("button", { name: "Turn on notifications" })).toHaveCount(0);
  await expect.poll(() => savedPhones(tag)).toBe(1);
  await open(app, "Attendance");
  await app.getByRole("button", { name: "Scan the code" }).click();
  expect(await app.evaluate(() => localStorage.getItem("scanned"))).toBe("yes");
  await expectNoOverflow(app);

  // The first scan sets the fingerprint up, and the second one uses it.
  await open(owner, "Attendance");
  await expect(owner.getByRole("button", { name: "Scan the code" })).toHaveCount(0);
  await owner.getByRole("link", { name: "Pune", exact: true }).click();
  await expect(owner.getByRole("img", { name: "QR code for staff" })).toBeVisible();
  const branchId = owner.url().split("/").pop()!;
  const scan = async () => (await (await owner.request.get(`${base}/code/branch/${branchId}`)).json()).link as string;
  await app.goto(await scan());
  await app.getByRole("button", { name: "Set up fingerprint on this phone" }).click();
  await expect(app.getByText("Your time is recorded and waits for approval.")).toBeVisible();
  await app.goto(await scan());
  await app.getByRole("button", { name: "Confirm with your fingerprint" }).click();
  await expect(app.getByText("Your time is recorded and waits for approval.")).toBeVisible();

  // An owner cannot buy a plan in the app, and cannot leave others behind without an owner.
  await asApp(owner, tag);
  await owner.goto("/");
  await expect(owner.getByRole("link", { name: "Create an institute" })).toHaveCount(0);
  await owner.goto("/account");
  await owner.getByText("Delete my account").first().click();
  await owner.getByLabel("Type your email to confirm").fill(mail("owner"));
  await owner.getByRole("button", { name: "Delete my account now" }).click();
  await expect(owner.getByText("You are the only owner")).toBeVisible();

  await app.goto("/account");
  await app.getByText("Delete my account").first().click();
  await app.getByLabel("Type your email to confirm").fill("someone@example.com");
  await app.getByRole("button", { name: "Delete my account now" }).click();
  await expect(app.getByText("This is not the email of your account.")).toBeVisible();
  await app.getByLabel("Type your email to confirm").fill(mail("tara"));
  await app.getByRole("button", { name: "Delete my account now" }).click();
  await expect(app.getByText("Your account is deleted.")).toBeVisible();
  expect(await savedPhones(tag)).toBe(0);
  await app.getByLabel("Email").fill(mail("tara"));
  await app.getByLabel("Password").fill(PASSWORD);
  await app.getByRole("button", { name: "Sign in" }).click();
  await expect(app.getByText("The email or password is not correct.")).toBeVisible();
  await owner.goto(`${base}/people`);
  await expect(owner.getByText("Deleted account").first()).toBeVisible();
  // The same email can start again.
  await app.goto("/sign-up");
  await fillSignUp(app, "Tara Again", mail("tara"));
  await expect(app.getByText("You are not part of an institute yet.")).toBeVisible();
});

test("the page with the Android app offers the download, and the app itself does not", async ({ page }, info) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Get the Android app" }).click();
  await expect(page.getByRole("link", { name: "Download the app" })).toHaveAttribute("href", /\/api\/health$/);
  await expectNoOverflow(page);
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/app-${info.project.name}.png`, fullPage: true });
  await asApp(page, `download-${info.project.name}`);
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Get the Android app" })).toHaveCount(0);
});
