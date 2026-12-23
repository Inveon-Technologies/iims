import { Bell, CalendarDays, CircleAlert, ClipboardList, IndianRupee, ListChecks, PhoneCall, Users, UsersRound, type LucideIcon } from "lucide-react";
import { and, count, eq, lte, sql } from "drizzle-orm";
import { BatchCard } from "@/components/batch-card";
import { BranchFigures } from "@/components/branch-figures";
import { CampusArt } from "@/components/campus-art";
import { Stat } from "@/components/stat";
import { ButtonLink, Card } from "@/components/ui";
import { LiveClassList } from "@/components/live-class-list";
import { asUser } from "@/db";
import { assignments, branches, enquiries, liveClasses, memberships, quizzes } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { isToDo } from "@/lib/assignments";
import { loadBatches } from "@/lib/batch-list";
import { holidayOn, loadHolidays } from "@/lib/calendar";
import { loadBranchFigures } from "@/lib/dashboard";
import { loadDue } from "@/lib/fees";
import { loadLiveClasses } from "@/lib/live-classes";
import { formatMoney } from "@/lib/money";
import { countUnread } from "@/lib/notices";
import { isToMark, isToTake } from "@/lib/quizzes";
import { hasClassOn, today } from "@/lib/teaching";

export default async function OverviewPage({ params }: PageProps<"/i/[slug]">) {
  const { slug } = await params;
  const { user, institute, isOwner, isStaff, canManagePeople, can, roles } = await requireInstitute(slug);

  const inClasses = !isStaff || roles.includes("teacher") || can("teaching");
  const now = today(institute.timezone);
  const { people, off, unread, toDo, lessons, quizCount, branchCount, callCount, fees, list, roster, figuresByBranch } = await asUser(user.id, async (tx) => ({
    off: await loadHolidays(tx, institute.id, now.date, now.date),
    unread: await countUnread(tx, institute.id),
    people: await tx
      .select({ role: memberships.role, total: count() })
      .from(memberships)
      .where(and(eq(memberships.instituteId, institute.id), eq(memberships.status, "active")))
      .groupBy(memberships.role),
    toDo: await tx.$count(
      assignments,
      and(eq(assignments.instituteId, institute.id), eq(assignments.isActive, true), isToDo(user.id)),
    ),
    // What is on now, or starts within a day.
    lessons: await loadLiveClasses(
      tx, and(eq(liveClasses.instituteId, institute.id), sql`${liveClasses.startsAt} < now() + interval '1 day'`), true, 3,
    ),
    quizCount: await tx.$count(
      quizzes,
      and(eq(quizzes.instituteId, institute.id), eq(quizzes.isActive, true), isStaff ? isToMark : isToTake(user.id)),
    ),
    branchCount: await tx.$count(branches, and(eq(branches.instituteId, institute.id), eq(branches.isActive, true))),
    callCount: can("enquiries")
      ? await tx.$count(
          enquiries,
          and(eq(enquiries.instituteId, institute.id), eq(enquiries.status, "open"), lte(enquiries.nextCallOn, now.date)),
        )
      : 0,
    // Staff see what their branches are owed, and a student sees their own.
    fees: await loadDue(tx, institute.id, now.date),
    figuresByBranch: canManagePeople ? await loadBranchFigures(tx, institute.id, now.date) : [],
    ...(await loadBatches(tx, institute.id)),
  }));
  const total = (role: string) => people.find((row) => row.role === role)?.total ?? 0;

  const open = list.filter(({ batch }) => batch.isActive);
  const classesToday = open.filter(({ batch }) => hasClassOn(batch, now) && !holidayOn(off, batch.branchId, now.date));
  // A teacher's own students, each counted once even when they are in two batches.
  const openIds = new Set(open.map(({ batch }) => batch.id));
  const students = new Set(
    roster.filter((row) => row.role === "student" && openIds.has(row.batchId)).map((row) => row.membershipId),
  );
  const sum = (key: "students" | "collected" | "overdue") => figuresByBranch.reduce((all, row) => all + row[key], 0);
  const overdue = sum("overdue");
  const base = `/i/${slug}`;
  const many = (amount: number, one: string, more: string) => (amount === 1 ? `1 ${one}` : `${amount} ${more}`);

  // Everything that waits for this person, the most urgent first.
  const waiting: { icon: LucideIcon; text: string; href: string; action: string }[] = [
    ...(callCount > 0
      ? [{ icon: PhoneCall, text: `${many(callCount, "enquiry is", "enquiries are")} waiting for a call today.`, href: `${base}/enquiries`, action: "See who to call" }]
      : []),
    ...(quizCount > 0
      ? [{
          icon: ListChecks, href: `${base}/quizzes?show=todo`, action: isStaff ? "Mark the answers" : "Open quizzes",
          text: isStaff ? `${many(quizCount, "quiz has", "quizzes have")} written answers waiting for marks.` : `${many(quizCount, "quiz is", "quizzes are")} open for you now.`,
        }]
      : []),
    ...(toDo > 0
      ? [{
          icon: ClipboardList, href: `${base}/assignments?show=todo`, action: isStaff ? "Mark the work" : "See what to do",
          text: isStaff ? `${many(toDo, "assignment has", "assignments have")} work waiting for marks.` : `You have ${many(toDo, "assignment", "assignments")} to hand in.`,
        }]
      : []),
    ...(fees.due > 0
      ? [{
          icon: IndianRupee, href: `${base}/fees`, action: can("fees") ? "See who has to pay" : "See my fees",
          text: can("fees")
            ? `${many(fees.students, "student has", "students have")} ${formatMoney(fees.due)} of fees due.`
            : `You have ${formatMoney(fees.due)} of fees to pay.`,
        }]
      : []),
    ...(unread > 0
      ? [{ icon: Bell, text: `You have ${many(unread, "new notice", "new notices")}.`, href: `${base}/notices`, action: "Read" }]
      : []),
  ];
  const local = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: institute.timezone, ...options });
  const hour = Number(local({ hour: "numeric", hourCycle: "h23" }).format());
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <header className="relative isolate mb-6 overflow-hidden rounded-2xl bg-pine-900 px-5 pt-6 pb-46 text-white sm:px-8 sm:py-9">
        <CampusArt className="absolute right-0 bottom-0 -z-10 h-44 w-full sm:h-full sm:w-92 sm:[mask-image:linear-gradient(to_right,transparent,black_40%)]" />
        <h1 className="sr-only">Overview</h1>
        <p className="text-sm text-pine-200">{local({ weekday: "long", day: "numeric", month: "long" }).format()}</p>
        <p className="mt-1 max-w-md text-3xl font-bold tracking-tight text-balance sm:text-4xl">{greeting}, {user.name.split(" ")[0]}</p>
        <p className="mt-2 max-w-xs text-stone-100 sm:max-w-sm">
          {!inClasses ? "" : classesToday.length === 0 ? "No classes today" : many(classesToday.length, "class today", "classes today")}
          {waiting.length > 0 ? `${inClasses ? ", and " : ""}${many(waiting.length, "thing", "things")} to do.` : `${inClasses ? ". " : ""}Nothing is waiting for you.`}
        </p>
      </header>
      {canManagePeople && (
        <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Stat icon={UsersRound} label="Students" value={sum("students")} />
          <Stat icon={Users} label="Teachers" value={total("teacher")} />
          <Stat icon={IndianRupee} label="Collected this month" value={formatMoney(sum("collected"))} />
          <Stat icon={CircleAlert} label="Overdue fees" value={formatMoney(overdue)} alert={overdue > 0} />
        </dl>
      )}
      {inClasses && isStaff && !canManagePeople && (
        <dl className="grid grid-cols-2 gap-3 sm:gap-4">
          <Stat icon={Users} label="My batches" value={open.length} />
          <Stat icon={UsersRound} label="My students" value={students.size} />
        </dl>
      )}
      {(waiting.length > 0 || lessons.length > 0) && (
        <div className={`mt-6 grid items-start gap-6 ${waiting.length > 0 && lessons.length > 0 ? "xl:grid-cols-2" : ""}`}>
          {waiting.length > 0 && (
            <Card>
              <h2 className="text-lg font-bold">To do</h2>
              <ul className="mt-1 divide-y divide-stone-200">
                {waiting.map(({ icon: Icon, text, href, action }) => (
                  <li key={href} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 last:pb-0">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-marigold-100 text-marigold-900"><Icon aria-hidden className="size-5" /></span>
                    <p className="min-w-40 flex-1">{text}</p>
                    <ButtonLink href={href} variant="secondary">{action}</ButtonLink>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {lessons.length > 0 && (
            <Card>
              <h2 className="flex items-center gap-2 text-lg font-bold"><CalendarDays aria-hidden className="size-5 text-teal-700" />Next classes</h2>
              <LiveClassList slug={slug} rows={lessons} timezone={institute.timezone} showBatch />
            </Card>
          )}
        </div>
      )}
      {figuresByBranch.length > 0 && <BranchFigures rows={figuresByBranch} batches={open} date={now.date} />}
      {!canManagePeople && open.length === 0 && (
        <Card className="mt-6">
          <p>
            You have joined {institute.name}.{" "}
            {inClasses ? "Your classes will appear here once you are added to a batch." : "Your work is in the menu."}
          </p>
        </Card>
      )}
      {inClasses && (canManagePeople ? classesToday : open).length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-bold">{canManagePeople ? "Classes today" : "My batches"}</h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {(canManagePeople ? classesToday : open).map(({ batch, branch, students: size, ...rest }) => (
              <li key={batch.id}>
                <BatchCard
                  slug={slug}
                  batch={batch}
                  branch={canManagePeople ? branch : undefined}
                  students={isStaff ? size : undefined}
                  {...rest}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {isOwner && branchCount === 0 && (
        <Card className="mt-6">
          <p className="mb-4">Add your first branch. After that you can invite its admin, teachers and students.</p>
          <ButtonLink href={`/i/${slug}/branches/new`}>Add a branch</ButtonLink>
        </Card>
      )}
    </>
  );
}
