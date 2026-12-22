import Link from "next/link";
import { AppShell, type NavLink } from "@/components/institute-nav";
import { PersonCard } from "@/components/person-card";
import { requireInveon } from "@/lib/access";

export default async function InveonLayout({ children }: LayoutProps<"/inveon">) {
  const user = await requireInveon();
  const links: NavLink[] = [{ href: "/inveon", label: "Institutes" }, { href: "/inveon/plans", label: "Plans" }];
  return (
    <AppShell
      name="Inveon"
      groups={[{ links }]}
      main={links}
      person={<PersonCard name={user.name} />}
      brand={<Link href="/" className="flex min-h-11 items-center text-lg font-bold">Inveon admin</Link>}
    >
      {children}
    </AppShell>
  );
}
