import { expect, test } from "vitest";
import { describeChange } from "@/lib/activity";
import { branchForm, instituteForm } from "@/lib/forms";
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
