/**
 * Fills a running test site for the app's tests: an institute, a teacher, and the page with the reception's code.
 * Run it from the main folder: npx tsx tests/e2e/prepare-app.ts
 */
import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { createInstitute, invite, joinByInvitation, open } from "./people";

const SITE = "http://localhost:3100";
const browser = await chromium.launch();
const [owner, teacher] = await Promise.all([0, 1].map(async () => (await browser.newContext({ baseURL: SITE })).newPage()));
await createInstitute(owner, "Bright Academy", "asha.owner@example.com");
await invite(owner, "tara@example.com", "teacher");
await joinByInvitation(teacher, "Tara Teacher", "tara@example.com");
await open(owner, "Attendance");
await owner.getByRole("link", { name: "Pune", exact: true }).click();
await owner.getByRole("img", { name: "QR code for staff" }).waitFor();
const code = owner.url().replace(/\/attendance\/branch\//, "/code/branch/");
const cookie = (await owner.context().cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
await writeFile("/tmp/scan.sh", `curl --fail --silent --header '${`cookie: ${cookie}`}' '${code}' | node -pe 'JSON.parse(fs.readFileSync(0)).link'\n`);
await browser.close();
