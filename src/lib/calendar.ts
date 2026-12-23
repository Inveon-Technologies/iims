import "server-only";
import { and, asc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { admissions, assignments, batches, feeInstalments, holidays, liveClasses, memberships, quizzes } from "@/db/schema";
import { formatMoney } from "./money";
import { formatTimes, hasClassOn } from "./teaching";

export type CalendarKind = "holiday" | "class" | "online" | "deadline" | "quiz" | "fee";
export type CalendarEntry = { key: string; date: string; sort: string; kind: CalendarKind; title: string; note: string; href?: string };
export type Holiday = typeof holidays.$inferSelect;

export const kindLabels: Record<CalendarKind, string> = {
  holiday: "Holiday", class: "Class", online: "Planned class", deadline: "Assignment due", quiz: "Quiz or exam", fee: "Fee due",
};

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Every date from the first to the last. */
export const datesBetween = (from: string, to: string) =>
  Array.from({ length: Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1 }, (_, index) => iso(Date.parse(from) + index * DAY));

/** The full weeks, Monday to Sunday, that show one month such as 2027-01. */
export function weeksOf(month: string) {
  const first = Date.parse(`${month}-01`);
  const [year, number] = month.split("-").map(Number);
  const last = Date.UTC(year, number, 0);
  const weekday = (time: number) => new Date(time).getUTCDay() || 7;
  const days = datesBetween(iso(first - (weekday(first) - 1) * DAY), iso(last + (7 - weekday(last)) * DAY));
  return Array.from({ length: days.length / 7 }, (_, index) => days.slice(index * 7, index * 7 + 7));
}

export function monthBeside(month: string, step: number) {
  const [year, number] = month.split("-").map(Number);
  return iso(Date.UTC(year, number - 1 + step, 1)).slice(0, 7);
}

/** Whether a branch is closed on a date. A holiday without a branch is for all of them. */
export const holidayOn = (list: Holiday[], branchId: string, date: string) =>
  list.find((holiday) => (holiday.branchId === null || holiday.branchId === branchId) && holiday.fromOn <= date && date <= holiday.toOn);

export const loadHolidays = (tx: Transaction, instituteId: string, from: string, to: string) =>
  tx
    .select()
    .from(holidays)
    .where(and(eq(holidays.instituteId, instituteId), lte(holidays.fromOn, to), gte(holidays.toOn, from)))
    .orderBy(asc(holidays.fromOn), asc(holidays.name));

/** Everything with a date that the person may see. The database leaves out the rest. */
export async function loadCalendar(
  tx: Transaction,
  { instituteId, userId, slug, timezone, from, to, branchId }: { instituteId: string; userId: string; slug: string; timezone: string; from: string; to: string; branchId?: string },
) {
  const base = `/i/${slug}`;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, dateStyle: "short" });
  const clock = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, hour: "numeric", minute: "2-digit" });
  const order = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const between = (column: SQL | typeof assignments.dueAt | typeof quizzes.opensAt | typeof liveClasses.startsAt) =>
    sql`${column} >= ${from}::date::timestamp at time zone ${timezone} and ${column} < (${to}::date + 1)::timestamp at time zone ${timezone}`;

  const off = await loadHolidays(tx, instituteId, from, to);
  const weekly = await tx
    .select()
    .from(batches)
    .where(
      and(
        eq(batches.instituteId, instituteId), eq(batches.isActive, true), lte(batches.startsOn, to),
        or(isNull(batches.endsOn), gte(batches.endsOn, from)), branchId ? eq(batches.branchId, branchId) : undefined,
      ),
    );
  const names = new Map(
    (await tx.select({ id: batches.id, name: batches.name }).from(batches).where(eq(batches.instituteId, instituteId))).map(({ id, name }) => [id, name]),
  );
  const planned = await tx
    .select()
    .from(liveClasses)
    .where(and(eq(liveClasses.instituteId, instituteId), eq(liveClasses.isActive, true), between(liveClasses.startsAt), branchId ? eq(liveClasses.branchId, branchId) : undefined));
  const due = await tx
    .select()
    .from(assignments)
    .where(and(eq(assignments.instituteId, instituteId), eq(assignments.isActive, true), between(assignments.dueAt), branchId ? eq(assignments.branchId, branchId) : undefined));
  const tests = await tx
    .select()
    .from(quizzes)
    .where(and(eq(quizzes.instituteId, instituteId), eq(quizzes.isActive, true), between(quizzes.opensAt), branchId ? eq(quizzes.branchId, branchId) : undefined));
  // Only their own fees. What everyone else owes is on the Fees page.
  const fees = await tx
    .select()
    .from(feeInstalments)
    .where(
      and(
        eq(feeInstalments.instituteId, instituteId), gte(feeInstalments.dueOn, from), lte(feeInstalments.dueOn, to),
        sql`${feeInstalments.paidPaise} < ${feeInstalments.amountPaise}`,
        inArray(
          feeInstalments.admissionId,
          tx.select({ id: admissions.id }).from(admissions).innerJoin(memberships, eq(memberships.id, admissions.membershipId)).where(eq(memberships.userId, userId)),
        ),
      ),
    );

  const entries: CalendarEntry[] = [];
  for (const date of datesBetween(from, to)) {
    for (const holiday of off.filter((item) => item.fromOn <= date && date <= item.toOn && (!branchId || !item.branchId || item.branchId === branchId))) {
      entries.push({ key: `${holiday.id}-${date}`, date, sort: "", kind: "holiday", title: holiday.name, note: "" });
    }
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
    for (const batch of weekly) {
      if (!hasClassOn(batch, { date, weekday }) || holidayOn(off, batch.branchId, date)) continue;
      entries.push({ key: `${batch.id}-${date}`, date, sort: batch.startsAt.slice(0, 5), kind: "class", title: batch.name, note: formatTimes(batch), href: `${base}/batches/${batch.id}` });
    }
  }
  const at = (kind: CalendarKind, row: { id: string; name: string; batchId: string }, time: Date, href: string) =>
    entries.push({ key: row.id, date: day.format(time), sort: order.format(time), kind, title: row.name, note: `${clock.format(time)}, ${names.get(row.batchId) ?? ""}`, href });
  for (const row of planned) at("online", row, row.startsAt, `${base}/live/${row.id}`);
  for (const row of due) at("deadline", row, row.dueAt, `${base}/assignments/${row.id}`);
  for (const row of tests) at("quiz", row, row.opensAt, `${base}/quizzes/${row.id}`);
  for (const row of fees) {
    entries.push({
      key: `${row.admissionId}-${row.position}`, date: row.dueOn, sort: "00", kind: "fee",
      title: formatMoney(row.amountPaise - row.paidPaise), note: "", href: `${base}/fees`,
    });
  }
  return entries.sort((a, b) => (a.date + a.sort < b.date + b.sort ? -1 : a.date + a.sort > b.date + b.sort ? 1 : a.title.localeCompare(b.title)));
}
