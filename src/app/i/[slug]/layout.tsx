import Link from "next/link";
import { AppShell, type NavGroup, type NavLink } from "@/components/institute-nav";
import { PersonCard } from "@/components/person-card";
import { PhoneNotifications } from "@/components/phone-notifications";
import { SubscriptionNotice } from "@/components/subscription-notice";
import { Mark } from "@/components/ui";
import { asUser } from "@/db";
import { requireInstitute } from "@/lib/access";
import { logoPath } from "@/lib/logo";
import { countUnread } from "@/lib/notices";
import { roleLabels } from "@/lib/roles";

export default async function InstituteLayout({ children, params }: LayoutProps<"/i/[slug]">) {
  const { slug } = await params;
  const { institute, isOwner, isStaff, canManagePeople, can, roles, user } = await requireInstitute(slug);
  const isStudent = roles.includes("student");
  const unread = await asUser(user.id, (tx) => countUnread(tx, institute.id));
  const to = (label: NavLink["label"]): NavLink => ({ label, href: label === "Overview" ? `/i/${slug}` : `/i/${slug}/${label === "Classes" ? "live" : label.toLowerCase()}` });
  const only = (allowed: boolean, ...labels: NavLink["label"][]) => (allowed ? labels.map(to) : []);

  // Teachers and students always have the teaching pages. A team member has only the areas they were given.
  const inClasses = isStudent || roles.includes("teacher") || can("teaching");
  const punches = roles.some((role) => role !== "owner") && isStaff;

  const groups: NavGroup[] = [
    { links: [to("Overview"), to("Calendar"), { ...to("Notices"), count: unread }, to("Search")] },
    {
      title: isStaff ? "Teaching" : "Learning",
      links: [
        ...only(inClasses, "Batches"), ...only(isStaff, "Courses"), ...only(inClasses, "Classes"), ...only(inClasses || punches || can("salaries"), "Attendance"),
        ...only(inClasses, "Assignments", "Quizzes"), ...only(isStudent, "Progress"),
      ],
    },
    {
      title: "Students and fees",
      links: [
        ...only(can("enquiries"), "Enquiries", "Offers"), ...only(can("admissions"), "Admissions"), ...only(can("fees"), "Fees"), ...only(canManagePeople, "Messages"),
      ],
    },
    {
      title: "Institute",
      links: [
        ...only(isStudent && !can("fees"), "Fees"), to("Branches"), ...only(canManagePeople, "People"), ...only(isStaff, "Salaries"), ...only(canManagePeople, "Reports", "Activity"), ...only(isOwner, "Subscription", "Settings"),
      ],
    },
  ].filter(({ links }) => links.length > 0);
  // The four pages each role opens most, for the bottom of a phone.
  const main = canManagePeople
    ? only(true, "Overview", "Enquiries", "Fees", "Attendance")
    : inClasses
      ? only(true, "Overview", "Classes", "Attendance", isStudent ? "Progress" : "Assignments")
      : [to("Overview"), ...groups.flatMap(({ title, links }) => (title === "Students and fees" ? links : [])), to("Attendance"), to("Salaries")].slice(0, 4);

  return (
    <AppShell
      name="Institute"
      groups={groups}
      main={main}
      person={<PersonCard name={user.name} note={[...new Set(roles)].map((role) => roleLabels[role]).join(", ")} />}
      brand={
        <Link href="/" className="flex min-h-11 items-center gap-3 text-base leading-tight font-semibold focus-visible:outline-marigold-500" title="Your institutes">
          <Mark name={institute.name} color={institute.brandColor} logo={logoPath(institute)} className="size-9 ring-2 ring-white/20" />
          <span className="min-w-0 break-words">{institute.name}</span>
        </Link>
      }
    >
      {canManagePeople && <SubscriptionNotice slug={slug} userId={user.id} institute={institute} isOwner={isOwner} />}
      <PhoneNotifications />
      {children}
    </AppShell>
  );
}
