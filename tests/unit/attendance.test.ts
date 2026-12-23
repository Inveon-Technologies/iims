import { expect, test } from "vitest";
import { formatMinutes, workedMinutes } from "@/lib/attendance";
import { readPunches } from "@/lib/machines";
import { currentCode, isCurrentCode, issueTicket, isValidTicket, STEP_MS, ticketChallenge, type Place } from "@/lib/live-code";

const place: Place = { kind: "class", id: "one" };
const now = 1_800_000_000_000;

test("a code works while it is on the screen and shortly after", () => {
  const code = currentCode("secret", place, now);
  expect(currentCode("secret", place, now + STEP_MS)).not.toBe(code);
  expect(isCurrentCode("secret", place, code, now)).toBe(true);
  expect(isCurrentCode("secret", place, code, now + 2 * STEP_MS)).toBe(true);
  expect(isCurrentCode("secret", place, code, now + 3 * STEP_MS)).toBe(false);
  expect(isCurrentCode("secret", { ...place, id: "two" }, code, now)).toBe(false);
  expect(isCurrentCode("secret", { ...place, kind: "branch" }, code, now)).toBe(false);
  expect(isCurrentCode("other", place, code, now)).toBe(false);
  for (const bad of ["", "é".repeat(16), code + "x"]) expect(isCurrentCode("secret", place, bad, now)).toBe(false);
});

test("a scan belongs to one person and ends after three minutes", () => {
  const ticket = issueTicket("secret", place, "asha", now);
  expect(isValidTicket("secret", place, "asha", ticket, now + 179_000)).toBe(true);
  expect(isValidTicket("secret", place, "asha", ticket, now + 181_000)).toBe(false);
  expect(isValidTicket("secret", place, "ravi", ticket, now)).toBe(false);
  expect(isValidTicket("secret", { ...place, id: "two" }, "asha", ticket, now)).toBe(false);
  expect(isValidTicket("secret", place, "asha", `${now + 9e8}.${ticket.split(".")[1]}`, now)).toBe(false);
  for (const bad of ["", "abc", "1.2.3"]) expect(isValidTicket("secret", place, "asha", bad, now)).toBe(false);
  expect(ticketChallenge("secret", ticket)).not.toBe(ticketChallenge("secret", `${ticket}x`));
});

test("worked time counts only pairs of start and finish", () => {
  const at = (kind: "in" | "out", time: string) => ({ kind, punchedAt: new Date(`2027-01-04T${time}:00Z`) });
  expect(workedMinutes([at("out", "13:00"), at("in", "09:00"), at("in", "14:00"), at("out", "15:30")])).toBe(330);
  expect(workedMinutes([at("in", "09:00")])).toBe(0);
  expect(workedMinutes([at("out", "09:00")])).toBe(0);
  expect(formatMinutes(330)).toBe("5 h 30 min");
});

test("times from a machine are read line by line, and broken lines are left out", () => {
  const body = "12\t2026-12-23 09:01:10\t0\t1\t\t0\t0\r\n007\t2026-12-23 09:02:00\n\nnonsense\n5\t2026-02-30 09:00:00\t0\n6\t2026-12-23 25:00:00\t0\n8\t2026-12-23 09:03:00 extra\t0\n";
  expect(readPunches(body)).toEqual({
    count: 6,
    punches: [{ number: "12", at: "2026-12-23 09:01:10" }, { number: "007", at: "2026-12-23 09:02:00" }],
  });
  expect(readPunches("")).toEqual({ count: 0, punches: [] });
});
