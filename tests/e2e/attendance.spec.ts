import { expect, test, type Page } from "@playwright/test";
import { createInstitute, expectNoOverflow, invite, joinByInvitation, open, person } from "./people";

const HERE = { latitude: 18.52, longitude: 73.85, accuracy: 15 };

/** Gives the browser a place on the map, and a phone lock that accepts the finger. */
async function phone(page: Page, place: typeof HERE | null) {
  if (place) {
    await page.context().grantPermissions(["geolocation", "camera"]);
    await page.context().setGeolocation(place);
  } else {
    await page.context().grantPermissions(["camera"]);
  }
  const session = await page.context().newCDPSession(page);
  await session.send("WebAuthn.enable");
  await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2", transport: "internal", hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
    },
  });
}

test("a class and a teacher's day are recorded from scan to approval", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const tag = info.project.name;
  const offset = tag === "phone" ? 100 : 0;
  const mail = (name: string) => `${name}.attend.${tag}@example.com`;
  const shot = async (page: Page, name: string) => {
    await expectNoOverflow(page);
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/p4-${tag}-${name}.png`, fullPage: true });
  };
  const [owner, teacher, asha, ravi, meera] = await Promise.all([61, 62, 63, 64, 65].map((address) => person(browser, offset + address)));
  for (const page of [owner, teacher, asha, ravi, meera]) page.setDefaultTimeout(10_000);

  // One branch with a location, one teacher and three students in a batch.
  await createInstitute(owner, `Attend School ${tag}`, mail("owner"));
  const base = new URL(owner.url()).pathname.replace("/branches", "");
  await owner.getByRole("link", { name: /Edit/ }).first().click();
  await owner.getByLabel("Latitude").fill(String(HERE.latitude));
  await owner.getByLabel("Longitude").fill(String(HERE.longitude));
  await owner.getByRole("button", { name: /Save/ }).click();
  await expect(owner.getByText(/saved/i)).toBeVisible();
  for (const [page, name, role] of [[teacher, "Tara Teacher", "teacher"], [asha, "Asha Kumar", "student"], [ravi, "Ravi Far", "student"], [meera, "Meera Absent", "student"]] as const) {
    const email = mail(name.split(" ")[0].toLowerCase() + role);
    await invite(owner, email, role);
    await joinByInvitation(page, name, email);
  }
  await open(owner, "Courses");
  await owner.getByLabel("Course name").fill("Python");
  await owner.getByRole("button", { name: "Add course" }).click();
  await expect(owner.getByRole("heading", { name: "Python" })).toBeVisible();
  await open(owner, "Batches");
  await owner.getByRole("link", { name: "Add a batch" }).click();
  await owner.getByLabel("Batch name").fill("Morning");
  await owner.getByLabel("Class starts at").fill("09:00");
  await owner.getByLabel("Class ends at").fill("10:00");
  await owner.getByRole("button", { name: "Add batch" }).click();
  await expect(owner.getByRole("heading", { name: "Morning" })).toBeVisible();
  await owner.getByText("Add teachers").first().click();
  await owner.getByLabel("Tara Teacher").check();
  await owner.getByRole("button", { name: "Add teachers" }).click();
  await expect(owner.getByRole("button", { name: "Remove Tara Teacher from this batch" })).toBeVisible();
  await owner.getByText("Add students").first().click();
  for (const name of ["Asha Kumar", "Ravi Far", "Meera Absent"]) await owner.getByLabel(name).check();
  await owner.getByRole("button", { name: "Add students" }).click();
  await expect(owner.getByRole("button", { name: "Remove Meera Absent from this batch" })).toBeVisible();

  // The teacher opens the class. Its code changes.
  await open(teacher, "Batches");
  await teacher.getByRole("link", { name: "Morning" }).click();
  await expect(teacher.getByRole("heading", { name: "Morning" })).toBeVisible();
  await teacher.getByRole("main").getByRole("link", { name: "Attendance" }).click();
  await teacher.getByRole("button", { name: "Take attendance now" }).click();
  await expect(teacher.getByRole("img", { name: "QR code for this class" })).toBeVisible();
  await shot(teacher, "class");
  const classUrl = teacher.url();
  const scan = async (page: Page, kind: string, id: string) =>
    (await (await page.request.get(`${base}/code/${kind}/${id}`)).json()).link as string;
  const sessionId = classUrl.split("/").pop()!;
  const first = await scan(teacher, "class", sessionId);
  expect((await asha.request.get(`${base}/code/class/${sessionId}`)).status()).toBe(404);

  // Asha is in class and confirms with a selfie.
  await phone(asha, HERE);
  await asha.goto(first.replace(/c=.{4}/, "c=AAAA"));
  await expect(asha.getByText("This code is no longer valid.")).toBeVisible();
  await asha.goto(await scan(teacher, "class", sessionId));
  await shot(asha, "scan");
  await asha.getByRole("button", { name: "Confirm with a selfie" }).click();
  await expect.poll(() => asha.locator("video").evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
  await asha.getByRole("button", { name: "Take photo and send" }).click();
  await expect(asha.getByText("You are marked. Your teacher will approve it.")).toBeVisible();

  // Ravi is 5 km away and sets up his fingerprint.
  await phone(ravi, { ...HERE, latitude: HERE.latitude + 0.045 });
  await ravi.goto(await scan(teacher, "class", sessionId));
  await ravi.getByRole("button", { name: "Set up fingerprint on this phone" }).click();
  await expect(ravi.getByText("You are marked. Your teacher will approve it.")).toBeVisible();

  // The teacher sees the photo and the warning, and decides.
  await expect(teacher.getByText("2 waiting")).toBeVisible({ timeout: 15_000 });
  await expect(teacher.getByText("Far from the branch")).toBeVisible();
  await expect(teacher.getByText("5.0 km from the branch")).toBeVisible();
  const selfie = teacher.getByRole("img", { name: "Selfie of Asha Kumar" });
  await expect.poll(() => selfie.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(480);
  const selfieUrl = (await selfie.getAttribute("src"))!;
  expect((await ravi.request.get(selfieUrl)).status()).toBe(404);
  await shot(teacher, "waiting");
  await teacher.getByRole("button", { name: "Approve 1 with nothing unusual" }).click();
  await expect(teacher.getByText("1 present, 1 waiting")).toBeVisible();
  await teacher.getByRole("button", { name: "Decline Ravi Far" }).click();
  await teacher.getByRole("button", { name: "Finish attendance" }).click();
  await expect(teacher.getByRole("button", { name: "Mark present Meera Absent" })).toBeVisible();
  await expect(teacher.getByRole("img", { name: "QR code for this class" })).toHaveCount(0);
  await teacher.getByRole("link", { name: "All classes" }).click();
  await expect(teacher.getByText("1 of 3 present")).toBeVisible();
  await expect(teacher.getByText("100%, 1 of 1")).toBeVisible();
  await shot(teacher, "batch");
  await open(asha, "Attendance");
  await expect(asha.getByText("100%")).toBeVisible();
  await shot(asha, "own");
  expect((await asha.goto(`${base}/batches`))?.status()).toBe(200);

  // The teacher starts work with a new fingerprint, and finishes with the same one.
  await open(owner, "Attendance");
  await owner.getByRole("link", { name: "Pune", exact: true }).click();
  await expect(owner.getByRole("img", { name: "QR code for staff" })).toBeVisible();
  const branchId = owner.url().split("/").pop()!;
  await phone(teacher, HERE);
  await teacher.goto(await scan(owner, "branch", branchId));
  await expect(teacher.getByRole("heading", { name: "Start work at Pune" })).toBeVisible();
  await teacher.getByRole("button", { name: "Set up fingerprint on this phone" }).click();
  await expect(teacher.getByText("Your time is recorded and waits for approval.")).toBeVisible();
  // The page stays as it was: loading it again with a code that is too old would hide the answer.
  await expect(teacher.getByRole("heading", { name: "Start work at Pune" })).toBeVisible();
  await teacher.goto(await scan(owner, "branch", branchId));
  await expect(teacher.getByRole("heading", { name: "Finish work at Pune" })).toBeVisible();
  await teacher.getByRole("button", { name: "Confirm with your fingerprint" }).click();
  await expect(teacher.getByText("Your time is recorded and waits for approval.")).toBeVisible();
  expect((await asha.goto(await scan(owner, "branch", branchId)))?.status()).toBe(404);

  await open(owner, "Attendance");
  await expect(owner.getByText("New phone").first()).toBeVisible();
  await owner.getByRole("button", { name: "Approve start of Tara Teacher" }).click();
  await expect(owner.getByRole("button", { name: "Approve start of Tara Teacher" })).toHaveCount(0);
  await shot(owner, "staff");
  await open(teacher, "Attendance");
  await expect(teacher.getByText(/^Started at/)).toBeVisible();

  // A manager can let someone use a new phone.
  await open(owner, "People");
  await owner.getByRole("button", { name: "Allow a new phone for Tara Teacher" }).click();
  await expect(owner.getByRole("button", { name: "Allow a new phone for Tara Teacher" })).toHaveCount(0);
  await open(owner, "Activity");
  await expect(owner.getByText("removed the phone of Tara Teacher.")).toBeVisible();
  await expect(owner.getByText("finished attendance for the batch Morning.")).toBeVisible();
});
