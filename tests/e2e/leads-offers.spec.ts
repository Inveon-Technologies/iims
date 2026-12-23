import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { MAIL_DIR } from "./mail";
import { createInstitute, expectNoOverflow, open, person } from "./people";

test("leads from Instagram and WhatsApp arrive, and get an offer they can stop", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const isPhone = tag === "phone";
  const offset = isPhone ? 100 : 0;
  const owner = await person(browser, offset + 34);
  const visitor = await person(browser, offset + 35);
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/leads-${tag}-${name}.png`, fullPage: true });
  };
  await createInstitute(owner, `Lead School ${tag}`, `owner.lead.${tag}@example.com`);
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Python", exact: true })).toBeVisible();

  // The owner connects the Meta app, a page and a number.
  await open(owner, "Settings");
  await owner.getByRole("link", { name: "Facebook and WhatsApp leads" }).click();
  const secret = "0123456789abcdef0123456789abcdef";
  await owner.getByLabel("App secret").fill(secret);
  await owner.getByRole("button", { name: "Save app secret" }).click();
  await expect(owner.getByText("Callback URL")).toBeVisible();
  const hook = await owner.getByText(/\/api\/leads\/[a-z0-9]+$/).innerText();
  const verify = await owner.locator("dt", { hasText: "Verify token" }).locator("+ dd").innerText();
  const check = (word: string) => owner.request.get(`${hook}?hub.mode=subscribe&hub.verify_token=${word}&hub.challenge=4711`);
  expect(await (await check(verify)).text()).toBe("4711");
  expect((await check("wrong")).status()).toBe(403);

  const [pageId, numberId] = isPhone ? ["20001", "20002"] : ["10001", "10002"];
  const pageCard = owner.getByRole("button", { name: "Connect page" }).locator("xpath=ancestor::form");
  await pageCard.getByLabel("Page ID").fill(pageId);
  await pageCard.getByLabel("Access token").fill("a-token-that-meta-refuses");
  await pageCard.getByLabel("Course").selectOption("Python");
  await pageCard.getByRole("button").click();
  await expect(owner.getByText("Meta does not accept the access token.")).toBeVisible();
  await expect(pageCard.getByLabel("Page ID")).toHaveValue(pageId);
  await pageCard.getByLabel("Access token").fill("owner-token-from-meta");
  await pageCard.getByRole("button").click();
  await expect(owner.getByText("Page connected.")).toBeVisible();
  const numberCard = owner.getByRole("button", { name: "Connect number" }).locator("xpath=ancestor::form");
  await numberCard.getByLabel("Name").fill("Pune WhatsApp");
  await numberCard.getByLabel("Phone number ID").fill(numberId);
  await numberCard.getByLabel("WhatsApp Business Account ID").fill("30001");
  await numberCard.getByLabel("Access token").fill("owner-token-from-meta");
  await numberCard.getByRole("button").click();
  await expect(owner.getByText("Number connected.")).toBeVisible();
  await expect(owner.getByText("Bright Page")).toBeVisible();
  await shot(owner, "settings");

  // Meta tells us about two filled-in forms and a WhatsApp message. A call without the right signature changes nothing.
  const call = async (body: object, key = secret) => {
    const data = JSON.stringify(body);
    const signature = `sha256=${createHmac("sha256", key).update(data).digest("hex")}`;
    return (await owner.request.post(hook, { data, headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature } })).status();
  };
  const leads = (...ids: string[]) => ({
    object: "page", entry: [{ id: pageId, changes: ids.map((id) => ({ field: "leadgen", value: { leadgen_id: id, page_id: pageId } })) }],
  });
  const chat = {
    object: "whatsapp_business_account",
    entry: [{ id: "30001", changes: [{ field: "messages", value: {
      metadata: { phone_number_id: numberId }, contacts: [{ wa_id: "919800011122", profile: { name: "Wasim Whatsapp" } }],
      messages: [{ id: `wamid.${tag}`, from: "919800011122", type: "text", text: { body: "What are the fees for Python?" } }],
    } }] }],
  };
  expect(await call(leads(`1${pageId}`), "wrong")).toBe(403);
  expect(await call(leads(`1${pageId}`, `9${pageId}`))).toBe(200);
  expect(await call(leads(`1${pageId}`))).toBe(200);
  expect(await call(chat)).toBe(200);
  expect(await call(chat)).toBe(200);
  await open(owner, "Enquiries");
  await expect(owner.getByRole("heading", { name: "Enquiries" })).toBeVisible();
  await expect(async () => {
    await owner.reload();
    await expect(owner.getByRole("link", { name: "Isha Instagram" })).toBeVisible({ timeout: 1_000 });
    await expect(owner.getByText("Neha Nophone")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(owner.getByRole("link", { name: "Isha Instagram" })).toHaveCount(1);
  await expect(owner.getByRole("link", { name: "Wasim Whatsapp" })).toHaveCount(1);
  await shot(owner, "enquiries");
  await owner.getByRole("button", { name: "Remove the lead from Neha Nophone" }).click();
  await expect(owner.getByText("Leads that need you")).toHaveCount(0);

  // An offer is made and stands beside the enquiry it fits.
  await open(owner, "Offers");
  await owner.getByLabel("Offer", { exact: true }).fill("10% off for early birds");
  await owner.getByLabel("Details (optional)").fill("Join before the new batch starts.");
  await owner.getByLabel("Until").fill("2020-01-01");
  await owner.getByRole("button", { name: "Make offer" }).click();
  await expect(owner.getByText("End on or after the start date.")).toBeVisible();
  await owner.getByLabel("Until").fill("2099-01-31");
  await owner.getByRole("button", { name: "Make offer" }).click();
  await expect(owner.getByRole("heading", { name: "10% off for early birds" })).toBeVisible();
  await expect(owner.getByText("Nobody is waiting for this offer.")).toBeVisible();
  const offerUrl = owner.url();
  await open(owner, "Enquiries");
  await owner.getByRole("link", { name: "Isha Instagram" }).click();
  await expect(owner.getByText("Which time suits you?: Evening").first()).toBeVisible();
  await expect(owner.getByRole("link", { name: "10% off for early birds" })).toBeVisible();
  await shot(owner, "enquiry");

  // A visitor sees the offer on the form, and agrees to get offers.
  await open(owner, "Enquiries");
  await owner.getByRole("link", { name: "Form links" }).click();
  await owner.getByLabel("Form name").fill("Website");
  await owner.getByRole("button", { name: "Create form" }).click();
  await visitor.goto(await owner.getByText(/\/enquire\/[a-z2-9]{10}$/).innerText());
  await expect(visitor.getByText("10% off for early birds")).toBeVisible();
  await visitor.getByLabel("Name").fill("Veena Visitor");
  await visitor.getByLabel("Phone").fill("98765 11111");
  await visitor.getByRole("textbox", { name: "Email" }).fill(`veena.lead.${tag}@example.com`);
  await expect(visitor.getByLabel(/^Send me offers/)).not.toBeChecked();
  await visitor.getByLabel(/^Send me offers/).check();
  await shot(visitor, "form");
  await visitor.getByRole("button", { name: "Send enquiry" }).click();
  await expect(visitor.getByRole("heading", { name: "Thank you" })).toBeVisible();

  // Only the person who agreed is offered to send to, and only once.
  await owner.goto(offerUrl);
  await expect(owner.getByRole("checkbox", { name: /Veena Visitor/ })).toBeChecked();
  await expect(owner.getByRole("checkbox", { name: /Isha Instagram/ })).toHaveCount(0);
  await shot(owner, "offer");
  await owner.getByRole("button", { name: "Send offer" }).click();
  await expect(owner.getByText("Sent to 1 person")).toBeVisible();
  await expect(owner.getByText("Nobody is waiting for this offer.")).toBeVisible();

  // The link in the message stops the offers. At night the message itself waits, so the link is read from the database.
  const database = new Client({ connectionString: await readFile(path.join(MAIL_DIR, "database-url"), "utf8") });
  await database.connect();
  const { rows } = await database.query("select stop_code from enquiries where email = $1", [`veena.lead.${tag}@example.com`]);
  await database.end();
  await visitor.goto(`/stop/${rows[0].stop_code}`);
  await shot(visitor, "stop");
  await visitor.getByRole("button", { name: "Stop offers" }).click();
  await expect(visitor.getByRole("heading", { name: "You get no more offers" })).toBeVisible();
  expect((await visitor.goto("/stop/nothing"))?.status()).toBe(404);
});
