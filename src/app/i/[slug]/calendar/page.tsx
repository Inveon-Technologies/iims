import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, RowForm } from "@/components/action-form";
import { Tabs } from "@/components/list-tools";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { kindLabels, loadCalendar, loadHolidays, monthBeside, weeksOf, type CalendarEntry, type CalendarKind } from "@/lib/calendar";
import { weekdays } from "@/lib/roles";
import { formatDay, today } from "@/lib/teaching";
import { addHoliday, removeHoliday } from "./actions";

export const metadata: Metadata = { title: "Calendar" };

const colours: Record<CalendarKind, string> = {
  holiday: "bg-red-50 text-red-900 border-red-300", class: "bg-stone-100 text-stone-900 border-stone-300", online: "bg-teal-50 text-teal-900 border-teal-700",
  deadline: "bg-marigold-100 text-marigold-900 border-marigold-500", quiz: "bg-pine-100 text-pine-900 border-pine-700", fee: "bg-white text-stone-900 border-stone-500",
};
const MOST_IN_A_DAY = 4;

function Entry({ entry, full = false }: { entry: CalendarEntry; full?: boolean }) {
  const text = (
    <>
      <span className="font-medium break-words">{entry.title}</span>
      <span className={full ? "block text-sm opacity-90" : "block"}>
        {/* The colour is never the only sign of what something is. */}
        {[entry.kind === "class" && !full ? "" : kindLabels[entry.kind], entry.note].filter(Boolean).join(", ")}
      </span>
    </>
  );
  const style = `block rounded-md border-l-4 ${colours[entry.kind]} ${full ? "px-3 py-2" : "px-1.5 py-1 text-xs"}`;
  return entry.href ? <Link href={entry.href} className={`${style} hover:underline`}>{text}</Link> : <div className={style}>{text}</div>;
}

export default async function CalendarPage({ params, searchParams }: PageProps<"/i/[slug]/calendar">) {
  const { slug } = await params;
  const { user, institute, isOwner, canManagePeople, canManageBranch } = await requireInstitute(slug);
  const query = await searchParams;
  const { date } = today(institute.timezone);
  const month = typeof query.month === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(query.month) ? query.month : date.slice(0, 7);
  const weeks = weeksOf(month);
  const { branchList, entries, holidayList, branchId } = await asUser(user.id, async (tx) => {
    const branchList = await tx
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(and(eq(branches.instituteId, institute.id), eq(branches.isActive, true)))
      .orderBy(asc(branches.name));
    const branchId = branchList.find(({ id }) => id === query.branch)?.id;
    return {
      branchList, branchId,
      entries: await loadCalendar(tx, { instituteId: institute.id, userId: user.id, slug, timezone: institute.timezone, from: weeks[0][0], to: weeks.at(-1)![6], branchId }),
      holidayList: await loadHolidays(tx, institute.id, date, `${Number(date.slice(0, 4)) + 2}-01-01`),
    };
  });
  const byDay = Map.groupBy(entries, (entry) => entry.date);
  const inMonth = weeks.flat().filter((day) => day.startsWith(month));
  const title = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  const dayName = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const address = (to: { month?: string; branch?: string }) => {
    const next = { month, ...(branchId && { branch: branchId }), ...to };
    return `/i/${slug}/calendar?${new URLSearchParams(Object.entries(next).filter(([, value]) => value))}`;
  };
  const arrow = "grid size-11 place-items-center rounded-lg border border-stone-300 bg-white hover:border-stone-400";
  const branchNames = new Map(branchList.map(({ id, name }) => [id, name]));

  return (
    <>
      <PageTitle title="Calendar" />
      {canManagePeople && branchList.length > 1 && (
        <Tabs
          label="Branch"
          items={[
            { href: address({ branch: "" }), label: "All branches", current: !branchId },
            ...branchList.map(({ id, name }) => ({ href: address({ branch: id }), label: name, current: id === branchId })),
          ]}
        />
      )}
      <div className="mb-4 flex items-center gap-3">
        <Link href={address({ month: monthBeside(month, -1) })} aria-label="Month before" className={arrow}><ChevronLeft aria-hidden className="size-5" /></Link>
        <Link href={address({ month: monthBeside(month, 1) })} aria-label="Month after" className={arrow}><ChevronRight aria-hidden className="size-5" /></Link>
        <h2 className="text-xl font-bold">{title}</h2>
        {month !== date.slice(0, 7) && <Link href={address({ month: date.slice(0, 7) })} className="inline-flex min-h-11 items-center text-teal-800 underline">Today</Link>}
      </div>

      <Card className="hidden overflow-hidden p-0! lg:block">
        <table className="w-full table-fixed border-collapse">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>{weekdays.map((name) => <th key={name} scope="col" className="border-b border-stone-200 px-2 py-2 text-left text-sm font-medium text-stone-600">{name}</th>)}</tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day) => {
                  const list = byDay.get(day) ?? [];
                  const other = !day.startsWith(month);
                  return (
                    <td key={day} className={`h-28 border-b border-l border-stone-200 p-1.5 align-top first:border-l-0 ${other ? "bg-stone-50" : ""}`}>
                      <span className={`mb-1 inline-grid size-7 place-items-center rounded-full text-sm tabular-nums ${day === date ? "bg-pine-900 font-semibold text-white" : other ? "text-stone-500" : ""}`}>
                        {Number(day.slice(8))}
                      </span>
                      <div className="space-y-1">
                        {list.slice(0, list.length > MOST_IN_A_DAY ? MOST_IN_A_DAY - 1 : MOST_IN_A_DAY).map((entry) => <Entry key={entry.key} entry={entry} />)}
                        {list.length > MOST_IN_A_DAY && (
                          <details className="text-xs">
                            <summary className="cursor-pointer py-1 text-teal-800 underline">{list.length - MOST_IN_A_DAY + 1} more</summary>
                            <div className="space-y-1">{list.slice(MOST_IN_A_DAY - 1).map((entry) => <Entry key={entry.key} entry={entry} />)}</div>
                          </details>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="space-y-4 lg:hidden">
        {!inMonth.some((day) => byDay.has(day)) && <Card>Nothing is planned in this month.</Card>}
        {inMonth.filter((day) => byDay.has(day)).map((day) => (
          <section key={day} id={day}>
            <h3 className={`mb-2 font-semibold ${day < date ? "text-stone-600" : ""}`}>{dayName.format(new Date(`${day}T00:00:00Z`))}{day === date && ", today"}</h3>
            <div className="space-y-2">{byDay.get(day)!.map((entry) => <Entry key={entry.key} entry={entry} full />)}</div>
          </section>
        ))}
      </div>

      {(canManagePeople || holidayList.length > 0) && (
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="mb-2 text-lg font-bold">Coming holidays</h2>
            {holidayList.length === 0 && <p className="text-stone-600">None yet.</p>}
            <ul className="divide-y divide-stone-200">
              {holidayList.map((holiday) => (
                <li key={holiday.id} className="flex min-h-11 items-center justify-between gap-4 py-2">
                  <div>
                    <p className="font-medium">{holiday.name}</p>
                    <p className="text-sm text-stone-600">
                      {formatDay(holiday.fromOn)}{holiday.toOn !== holiday.fromOn && ` to ${formatDay(holiday.toOn)}`}
                      {branchList.length > 1 && `, ${holiday.branchId ? branchNames.get(holiday.branchId) ?? "one branch" : "all branches"}`}
                    </p>
                  </div>
                  {(holiday.branchId ? canManageBranch(holiday.branchId) : isOwner) && (
                    <RowForm action={removeHoliday.bind(null, slug, holiday.id)} submit="Remove" label={`Remove the holiday ${holiday.name}`} />
                  )}
                </li>
              ))}
            </ul>
          </Card>
          {canManagePeople && (isOwner || branchList.length > 0) && (
            <Card>
              <h2 className="mb-4 text-lg font-bold">Add a holiday</h2>
              <ActionForm action={addHoliday.bind(null, slug)} submit="Add holiday">
                <FormField label="Name" name="name" required maxLength={100} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="First day" name="fromOn" type="date" required />
                  <FormField label="Last day" name="toOn" type="date" hint="Leave empty for one day" />
                </div>
                <FormSelect label="Branch" name="branchId" defaultValue="">
                  {isOwner && <option value="">All branches</option>}
                  {branchList.filter(({ id }) => canManageBranch(id)).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </FormSelect>
              </ActionForm>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
