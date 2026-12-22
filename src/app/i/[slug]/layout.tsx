import Link from "next/link";
import { SignOutButton } from "@/components/auth-forms";
import { InstituteNav } from "@/components/institute-nav";
import { SubscriptionNotice } from "@/components/subscription-notice";
import { requireInstitute } from "@/lib/access";

export default async function InstituteLayout({ children, params }: LayoutProps<"/i/[slug]">) {
  const { slug } = await params;
  const { institute, isOwner, isStaff, canManagePeople, roles, user } = await requireInstitute(slug);
  const base = `/i/${slug}`;
  const links = [
    { href: base, label: "Overview" },
    { href: `${base}/batches`, label: "Batches" },
    ...(isStaff ? [{ href: `${base}/courses`, label: "Courses" }] : []),
    { href: `${base}/live`, label: "Classes" },
    { href: `${base}/assignments`, label: "Assignments" },
    { href: `${base}/quizzes`, label: "Quizzes" },
    { href: `${base}/attendance`, label: "Attendance" },
    ...(roles.includes("student") ? [{ href: `${base}/progress`, label: "Progress" }] : []),
    { href: `${base}/branches`, label: "Branches" },
    ...(canManagePeople || roles.includes("student") ? [{ href: `${base}/fees`, label: "Fees" }] : []),
    ...(canManagePeople
      ? [
          { href: `${base}/enquiries`, label: "Enquiries" },
          { href: `${base}/admissions`, label: "Admissions" },
          { href: `${base}/messages`, label: "Messages" },
          { href: `${base}/people`, label: "People" },
          { href: `${base}/reports`, label: "Reports" },
          { href: `${base}/activity`, label: "Activity" },
        ]
      : []),
    ...(isOwner ? [{ href: `${base}/subscription`, label: "Subscription" }, { href: `${base}/settings`, label: "Settings" }] : []),
  ];

  return (
    <>
      <header className="print:hidden border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 px-4 pt-3">
          <Link href="/" className="flex min-h-11 items-center gap-3 font-semibold" title="Your institutes">
            <span
              aria-hidden
              className="grid size-9 place-items-center rounded-md bg-(--brand) text-white"
              style={{ "--brand": institute.brandColor } as React.CSSProperties}
            >
              {institute.name.charAt(0).toUpperCase()}
            </span>
            {institute.name}
          </Link>
          <div className="flex items-center gap-4 text-sm text-stone-600">
            <span>{user.name}</span>
            <SignOutButton />
          </div>
          <InstituteNav links={links} />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        {canManagePeople && <SubscriptionNotice slug={slug} userId={user.id} institute={institute} isOwner={isOwner} />}
        {children}
      </main>
    </>
  );
}
