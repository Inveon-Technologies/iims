import Link from "next/link";
import { AppShell, type NavGroup, type NavLink } from "@/components/institute-nav";
import { PersonCard } from "@/components/person-card";
import { PhoneNotifications } from "@/components/phone-notifications";
import { SubscriptionNotice } from "@/components/subscription-notice";
import { Mark } from "@/components/ui";
import { requireInstitute } from "@/lib/access";
import { roleLabels } from "@/lib/roles";

export default async function InstituteLayout({ children, params }: LayoutProps<"/i/[slug]">) {
  const { slug } = await params;
  const { institute, isOwner, isStaff, canManagePeople, roles, user } = await requireInstitute(slug);
  const isStudent = roles.includes("student");
  const to = (label: NavLink["label"]): NavLink => ({ label, href: label === "Overview" ? `/i/${slug}` : `/i/${slug}/${label === "Classes" ? "live" : label.toLowerCase()}` });
  const only = (allowed: boolean, ...labels: NavLink["label"][]) => (allowed ? labels.map(to) : []);

  const groups: NavGroup[] = [
    { links: [to("Overview")] },
    {
      title: isStaff ? "Teaching" : "Learning",
      links: [
        to("Batches"), ...only(isStaff, "Courses"), to("Classes"), to("Attendance"), to("Assignments"), to("Quizzes"), ...only(isStudent, "Progress"),
      ],
    },
    { title: "Students and fees", links: only(canManagePeople, "Enquiries", "Offers", "Admissions", "Fees", "Messages") },
    {
      title: "Institute",
      links: [
        ...only(isStudent && !canManagePeople, "Fees"), to("Branches"), ...only(canManagePeople, "People"), ...only(isStaff, "Salaries"), ...only(canManagePeople, "Reports", "Activity"), ...only(isOwner, "Subscription", "Settings"),
      ],
    },
  ].filter(({ links }) => links.length > 0);
  // The four pages each role opens most, for the bottom of a phone.
  const main = canManagePeople
    ? only(true, "Overview", "Enquiries", "Fees", "Attendance")
    : only(true, "Overview", "Classes", "Attendance", isStudent ? "Progress" : "Assignments");

  return (
    <AppShell
      name="Institute"
      groups={groups}
      main={main}
      person={<PersonCard name={user.name} note={[...new Set(roles)].map((role) => roleLabels[role]).join(", ")} />}
      brand={
        <Link href="/" className="flex min-h-11 items-center gap-3 text-base leading-tight font-semibold focus-visible:outline-marigold-500" title="Your institutes">
          <Mark name={institute.name} color={institute.brandColor} className="size-9 ring-2 ring-white/20" />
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
