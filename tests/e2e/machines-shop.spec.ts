import { expect, test } from "@playwright/test";
import { createBatch, createCourse, createInstitute, fillSignUp, invite, joinByInvitation, open, person, pictures } from "./people";

test("a fingerprint machine sends the times of a teacher, who still needs approval", async ({ browser, request }, info) => {
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.machine.${tag}@example.com`;
  const [owner, teacher] = await Promise.all([25, 26].map((address) => person(browser, offset + address)));
  const shot = pictures("machine", tag);
  const serial = `CQZ7${offset}233`;

  await createInstitute(owner, `Machine School ${tag}`, mail("owner"));
  await invite(owner, mail("teacher"), "Teacher", "Pune");
  await joinByInvitation(teacher, "Tara Teacher", mail("teacher"));
  const call = `/iclock/cdata?SN=${serial}`;
  expect((await request.get(call)).status()).toBe(403);

  await open(owner, "Attendance");
  await owner.getByRole("link", { name: "Fingerprint machines" }).click();
  await owner.getByLabel("Name", { exact: true }).fill("Front door");
  await owner.getByLabel("Serial number").fill(serial);
  await owner.getByRole("button", { name: "Add machine" }).click();
  await expect(owner.getByText("Never heard from.")).toBeVisible();
  await owner.getByLabel("Person").selectOption({ label: "Tara Teacher (Teacher)" });
  await owner.getByLabel("Number on the machine").fill("7");
  await owner.getByRole("button", { name: "Save number" }).click();
  await expect(owner.getByRole("button", { name: "Remove the number of Tara Teacher" })).toBeVisible();

  // The machine says hello, and sends a known and an unknown number.
  const hello = await request.get(`${call}&options=all&pushver=2.4.1`);
  expect(await hello.text()).toContain(`GET OPTION FROM: ${serial}`);
  const at = (minutes: number) => new Date(Date.now() + (330 - minutes) * 60_000).toISOString().slice(0, 19).replace("T", " ");
  const sent = await request.post(`${call}&table=ATTLOG&Stamp=1`, { data: `7\t${at(3)}\t0\t1\n99\t${at(2)}\t0\t1\n`, headers: { "Content-Type": "text/plain" } });
  expect(await sent.text()).toBe("OK: 2");
  await owner.reload();
  await expect(owner.getByText("Connected", { exact: true })).toBeVisible();
  await expect(owner.getByText("Number not known")).toBeVisible();
  await expect(owner.getByText("Recorded", { exact: true })).toBeVisible();
  await shot(owner, "1-machines");
  await open(owner, "Attendance");
  await expect(owner.getByText("Tara Teacher").first()).toBeVisible();
  await shot(owner, "2-approve");
});

test("a visitor buys a course and starts learning", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.shop.${tag}@example.com`;
  const [owner, buyer, late] = await Promise.all([27, 28, 29].map((address) => person(browser, offset + address)));
  const shot = pictures("shop", tag);

  await createInstitute(owner, `Shop School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await createCourse(owner, "Python for beginners", "Python", "Loops");
  await open(owner, "Settings");
  await owner.getByRole("link", { name: "Online payment" }).click();
  await owner.getByLabel("Key ID").fill("rzp_live_shop1234");
  await owner.getByLabel("Key secret").fill("right-secret");
  await owner.getByRole("button", { name: "Save keys" }).click();
  await expect(owner.getByText(/saved|connected/i).first()).toBeVisible();
  const batch = await createBatch(owner, "Evening");
  await owner.goto(`${batch}/sell`);
  await owner.getByLabel("Price (₹)").fill("4999");
  await owner.getByLabel("Places in the batch").fill("1");
  await owner.getByLabel("Text on the page").fill("Ten weeks of practice, from zero to your first program.");
  await owner.getByRole("button", { name: "Start the sale" }).click();
  await expect(owner.getByText("On sale", { exact: true })).toBeVisible();
  await shot(owner, "1-sell");

  // The visitor finds the course, makes an account and pays.
  await buyer.goto(base.replace("/i/", "/learn/"));
  await shot(buyer, "2-courses");
  await buyer.getByRole("link", { name: "Python for beginners" }).click();
  await expect(buyer.getByText("₹4,999")).toBeVisible();
  await expect(buyer.getByText("Basics")).toBeVisible();
  await shot(buyer, "3-course");
  const page = buyer.url();
  await buyer.getByRole("link", { name: "Create an account" }).click();
  await fillSignUp(buyer, "Bina Buyer", mail("buyer"));
  await expect(buyer).toHaveURL(page);
  await buyer.getByLabel("Phone").fill("9876500001");
  await buyer.getByRole("button", { name: "Pay ₹4,999" }).click();
  await expect(buyer.getByText(/parent/i).last()).toBeVisible();
  await buyer.getByLabel(/I am 18 or older/).check();
  await shot(buyer, "4-buy");
  await buyer.getByRole("button", { name: "Pay ₹4,999" }).click();
  await buyer.waitForURL(/127\.0\.0\.1:\d+\/page/);
  await buyer.getByRole("button", { name: "Pay now" }).click();
  await expect(buyer.getByRole("heading", { name: "Payment received" })).toBeVisible();
  await buyer.getByRole("link", { name: "Start learning" }).click();
  await expect(buyer.getByRole("heading", { name: "Overview" })).toBeVisible();
  await shot(buyer, "5-inside");
  await open(buyer, "Fees");
  await expect(buyer.getByRole("link", { name: "PUNE-R0001" })).toBeVisible();
  await buyer.goto(page);
  await expect(buyer.getByText("You are already in this course.")).toBeVisible();

  // The only place is taken.
  await late.goto(page);
  await expect(late.getByText("This course is full.")).toBeVisible();
  await owner.goto(`${batch}/sell`);
  await expect(owner.getByText("Bought by 1 student for ₹4,999.")).toBeVisible();
});
