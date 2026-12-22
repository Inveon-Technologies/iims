import Link from "next/link";
import { SignOutButton } from "@/components/auth-forms";
import { InstituteNav } from "@/components/institute-nav";
import { requireInveon } from "@/lib/access";

export default async function InveonLayout({ children }: LayoutProps<"/inveon">) {
  const user = await requireInveon();
  return (
    <>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 px-4 pt-3">
          <Link href="/" className="flex min-h-11 items-center font-semibold">Inveon admin</Link>
          <div className="flex items-center gap-4 text-sm text-stone-600">
            <span>{user.name}</span>
            <SignOutButton />
          </div>
          <InstituteNav links={[{ href: "/inveon", label: "Institutes" }, { href: "/inveon/plans", label: "Plans" }]} />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </>
  );
}
