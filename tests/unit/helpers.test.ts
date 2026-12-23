import { expect, test } from "vitest";
import { describeChange } from "@/lib/activity";
import { phoneKey } from "@/lib/enquiries";
import { batchForm, branchForm, callForm, enquiryForm, instituteForm, itemListForm, payForm, salaryLinesForm } from "@/lib/forms";
import { tooOften } from "@/lib/limit";
import { safePath, slugify } from "@/lib/paths";

test("safePath keeps people on this site", () => {
  expect(safePath("/invite/abc?x=1")).toBe("/invite/abc?x=1");
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)", undefined, ["/a"]]) {
    expect(safePath(bad)).toBe("/");
  }
});

test("slugify makes a usable address from any name", () => {
  expect(slugify("Inveon Institute, Pune!")).toBe("inveon-institute-pune");
  expect(slugify("Café Académie")).toBe("cafe-academie");
  expect(slugify("संस्थान")).toBe("institute");
  expect(slugify("a".repeat(49) + " bcd")).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
});

const branch = { name: "Main", code: "pune-1", attendanceRadiusM: "100" };

test("branch form accepts a missing location but not half of one", () => {
  expect(branchForm.parse(branch)).toMatchObject({ code: "PUNE-1", latitude: null, longitude: null, phone: null });
  expect(branchForm.parse({ ...branch, latitude: "18.52", longitude: "73.85" })).toMatchObject({ latitude: 18.52 });
  expect(branchForm.safeParse({ ...branch, latitude: "18.52" }).success).toBe(false);
  expect(branchForm.safeParse({ ...branch, latitude: "abc", longitude: "73" }).success).toBe(false);
  expect(branchForm.safeParse({ ...branch, latitude: "91", longitude: "73" }).success).toBe(false);
  expect(branchForm.safeParse({ ...branch, attendanceRadiusM: "" }).success).toBe(false);
});

test("settings form needs a working day", () => {
  const settings = { name: "Inveon", brandColor: "#0F766E", workingDays: ["1", "7"] };
  expect(instituteForm.parse(settings)).toMatchObject({ workingDays: [1, 7], brandColor: "#0f766e" });
  expect(instituteForm.safeParse({ ...settings, workingDays: [] }).success).toBe(false);
});

test("activity reads as a sentence", () => {
  expect(
    describeChange({ action: "updated", entityType: "branch", changes: { latitude: {}, longitude: {}, phone: {} }, subject: "Pune" }),
  ).toBe("changed the Pune branch's location and phone.");
  expect(describeChange({ action: "updated", entityType: "member", changes: { status: { from: "active", to: "suspended" } }, subject: "Meera" })).toBe(
    "stopped access for Meera.",
  );
});

test("a phone number is recognised however it is written", () => {
  for (const phone of ["+91 98765 43210", "09876543210", "98765-43210"]) expect(phoneKey(phone)).toBe("9876543210");
});

test("enquiry form needs a name and a real phone number", () => {
  expect(enquiryForm.parse({ name: "Kiran", phone: "98765 43210", email: " K@X.com " })).toEqual({
    name: "Kiran", phone: "98765 43210", email: "k@x.com", courseId: null, message: null, offersOk: false,
  });
  for (const phone of ["", "12345", "- - - - - - -", "call me maybe", "+      "]) {
    expect(enquiryForm.safeParse({ name: "Kiran", phone }).success, phone).toBe(false);
  }
});

test("every call needs a next date, unless the person is not interested", () => {
  expect(callForm.safeParse({ outcome: "no_answer" }).success).toBe(false);
  expect(callForm.safeParse({ outcome: "no_answer", nextCallOn: "2027-01-04" }).success).toBe(true);
  expect(callForm.safeParse({ outcome: "not_interested", nextCallOn: "" }).success).toBe(true);
});

test("a pasted syllabus keeps its order and drops empty lines", () => {
  expect(itemListForm.parse({ names: " One \r\n\r\nTwo\n" })).toEqual({ names: ["One", "Two"] });
  expect(itemListForm.safeParse({ names: " \n " }).success).toBe(false);
});

test("a batch must end after it starts", () => {
  const batch = { name: "Morning", startsOn: "2027-01-04", weekdays: ["1"], startsAt: "09:00", endsAt: "10:00" };
  expect(batchForm.safeParse(batch).success).toBe(true);
  expect(batchForm.safeParse({ ...batch, endsAt: "09:00" }).success).toBe(false);
  expect(batchForm.safeParse({ ...batch, endsOn: "2027-01-03" }).success).toBe(false);
  expect(batchForm.safeParse({ ...batch, onlineLink: "http://example.com" }).success).toBe(false);
});

test("one address is slowed down, and allowed again later", () => {
  for (let index = 0; index < 3; index++) expect(tooOften("a", 3, 1000)).toBe(false);
  expect(tooOften("a", 3, 1000)).toBe(true);
  expect(tooOften("b", 3, 1000)).toBe(false);
  expect(tooOften("a", 3, 1000 + 11 * 60_000)).toBe(false);
});

test("the parts of a salary must add up to exactly 100 percent", () => {
  const [one, two] = [crypto.randomUUID(), crypto.randomUUID()];
  const parse = (first: string, second: string) => payForm.safeParse({ monthly: "30,000", [`share_${one}`]: first, [`share_${two}`]: second });
  expect(parse("66.67", "33.33").data).toEqual({
    monthly: 3_000_000, hour: 0, perClass: 0, fees: 0, shares: [{ branch_id: one, percent: 66.67 }, { branch_id: two, percent: 33.33 }],
  });
  expect(parse("100", "").data?.shares).toEqual([{ branch_id: one, percent: 100 }]);
  for (const [first, second] of [["60", "30"], ["", ""], ["110", "-10"], ["half", "50"]]) expect(parse(first, second).success, `${first} ${second}`).toBe(false);
});

test("salary lines are added or taken away, and empty lines are left out", () => {
  const parse = (label: string[], amount: string[]) => salaryLinesForm.safeParse({ kind: ["add", "deduct"], label, amount });
  expect(parse(["Extra classes", "Leave"], ["500", "1,200.50"]).data).toEqual([
    { label: "Extra classes", amount: 50_000 }, { label: "Leave", amount: -120_050 },
  ]);
  expect(parse(["", ""], ["", ""]).data).toEqual([]);
  expect(parse(["Extra classes", ""], ["500", "20"]).success).toBe(false);
  expect(parse(["Extra classes", "Leave"], ["500", "many"]).success).toBe(false);
});
