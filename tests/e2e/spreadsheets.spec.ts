import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { mailLink } from "./mail";
import { createInstitute, expectNoOverflow, open, person } from "./people";

test("a list of students is checked, imported, invited and downloaded again", async ({ browser }, info) => {
  const tag = info.project.name;
  const mail = (name: string) => `${name}.sheets.${tag}@example.com`;
  const owner = await person(browser, tag === "phone" ? 171 : 71);
  owner.setDefaultTimeout(10_000);
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/p6-${tag}-${name}.png`, fullPage: true });
  };
  await createInstitute(owner, `Sheet School ${tag}`, mail("owner"));
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Python" })).toBeVisible();

  await open(owner, "Admissions");
  await owner.getByRole("link", { name: "Import a list" }).click();
  const example = owner.waitForEvent("download");
  await owner.getByRole("link", { name: "example file" }).click();
  const heading = (await readFile(await (await example).path(), "utf8")).replace("\uFEFF", "").split("\r\n")[0];
  expect(heading).toBe(
    "Student name,Phone,Email,Parent name,Parent phone,Course,Batch,Admission date,Fees to pay,Pay by,Date of birth,Agreed to WhatsApp",
  );

  // Cells copied from a spreadsheet arrive with tabs between them.
  const rows = (course: string) =>
    [
      heading.split(","),
      ["Asha Patil", "9876543210", mail("asha"), "Ravi Patil", "9876500000", "Python", "", "04/01/2026", "12,000", "01/02/2026", "", "Yes"],
      ["Ben Shah", "9876543211", "", "", "", course, "", "05/01/2026"],
    ].map((cells) => cells.join("\t")).join("\n");
  await owner.getByLabel("Students", { exact: true }).fill(rows("Java"));
  await owner.getByRole("button", { name: "Check the list" }).click();
  await expect(owner.getByText("1 row needs a correction. Nothing has been added.")).toBeVisible();
  await expect(owner.getByText("There is no open course “Java”.")).toBeVisible();
  await shot(owner, "problem");

  await owner.getByLabel("CSV file").setInputFiles({ name: "list.xlsx", mimeType: "application/zip", buffer: Buffer.from("PK") });
  await expect(owner.getByText("Save this file as CSV first")).toBeVisible();
  const csv = rows("Python").replace("12,000", "12000").replaceAll("\t", ",");
  await owner.getByLabel("CSV file").setInputFiles({ name: "list.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(owner.getByText("There is no open course “Java”.")).toBeHidden();
  await owner.getByRole("button", { name: "Check the list" }).click();
  await expect(owner.getByText("2 students will be added.")).toBeVisible();
  await expect(owner.getByText("admitted on 4 Jan 2026")).toBeVisible();
  await shot(owner, "check");
  await owner.getByRole("button", { name: "Add 2 students" }).click();
  await expect(owner.getByText("2 students added.")).toBeVisible();

  // The same list again adds nobody.
  await owner.goto(owner.url());
  await owner.getByLabel("Students", { exact: true }).fill(csv);
  await owner.getByRole("button", { name: "Check the list" }).click();
  await expect(owner.getByText("0 students will be added. 2 students will be skipped")).toBeVisible();

  await open(owner, "Admissions");
  await expect(owner.getByRole("link", { name: "Ben Shah" })).toBeVisible();
  await owner.getByRole("button", { name: "Email the invitation" }).click();
  const link = await mailLink(mail("asha"), /has invited you/);
  expect(link).toMatch(/\/invite\/[\w-]{20,}$/);
  await owner.reload();
  await expect(owner.getByText("an email but no invitation")).toBeHidden();
  const student = await person(browser, tag === "phone" ? 172 : 72);
  await student.goto(link);
  await expect(student.getByRole("link", { name: "Create an account" })).toBeVisible();

  await open(owner, "Overview");
  await expect(owner.getByRole("heading", { name: /by branch$/ })).toBeVisible();
  await expect(owner.getByRole("row", { name: /Pune/ })).toContainText(/2.*₹12,000/);
  await shot(owner, "overview");

  await open(owner, "Reports");
  await expect(owner.getByRole("heading", { name: "Reports" })).toBeVisible();
  await shot(owner, "reports");
  const download = owner.waitForEvent("download");
  await owner.getByRole("link", { name: "Download Students" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^students-\d{4}-\d\d-\d\d\.csv$/);
  const lines = (await readFile(await file.path(), "utf8")).split("\r\n");
  expect(lines[1]).toBe(`PUNE-0001,Asha Patil,9876543210,${mail("asha")},Ravi Patil,9876500000,,,Python,Pune,2026-01-04,No,12000,0,12000`);
  await open(owner, "Activity");
  await expect(owner.getByText("downloaded the spreadsheet Students.")).toBeVisible();
});
