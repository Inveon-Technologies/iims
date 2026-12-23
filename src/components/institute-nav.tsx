"use client";

import {
  Bell, BookOpen, Building2, CalendarCheck, CalendarDays, ChartColumn, ClipboardList, CreditCard, GraduationCap, History, House, IndianRupee, LayoutGrid, ListChecks, Menu,
  MessageSquare, PhoneCall, Search, Settings, Tag, TrendingUp, UserPlus, Users, Video, Wallet, X, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

const icons = {
  Overview: House, Batches: Users, Courses: BookOpen, Classes: Video, Assignments: ClipboardList, Quizzes: ListChecks, Attendance: CalendarCheck,
  Progress: TrendingUp, Branches: Building2, Fees: IndianRupee, Enquiries: PhoneCall, Admissions: UserPlus, Messages: MessageSquare,
  People: GraduationCap, Reports: ChartColumn, Activity: History, Subscription: CreditCard, Settings, Institutes: Building2, Plans: LayoutGrid,
  Offers: Tag, Salaries: Wallet, Calendar: CalendarDays, Notices: Bell, Search,
} satisfies Record<string, LucideIcon>;

export type NavLink = { href: string; label: keyof typeof icons; count?: number };
export type NavGroup = { title?: string; links: NavLink[] };

function useCurrent(home: string) {
  const pathname = usePathname();
  // The address of the first page is the start of all the others.
  return (href: string) => (href === home ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
}

function GroupedLinks({ name, groups, onChoose }: { name: string; groups: NavGroup[]; onChoose?: () => void }) {
  const isCurrent = useCurrent(groups[0].links[0].href);
  return (
    <nav aria-label={name} className="space-y-5">
      {groups.map(({ title, links }, index) => (
        <div key={title ?? index}>
          {title && <p className="mb-1 px-3 text-xs font-medium text-pine-200">{title}</p>}
          <ul className="space-y-0.5">
            {links.map(({ href, label, count }) => {
              const Icon = icons[label];
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onChoose}
                    aria-current={isCurrent(href) ? "page" : undefined}
                    className="group flex min-h-11 items-center gap-3 rounded-lg px-3 text-[0.9375rem] text-stone-100 transition-colors hover:bg-pine-800 focus-visible:outline-marigold-500 aria-[current=page]:bg-white aria-[current=page]:font-semibold aria-[current=page]:text-pine-900 lg:min-h-9"
                  >
                    <Icon aria-hidden className="size-[1.125rem] shrink-0 text-pine-200 group-aria-[current=page]:text-teal-700" />
                    {label}
                    {count ? <span className="ml-auto rounded-full bg-marigold-500 px-2 text-xs font-semibold text-pine-950 tabular-nums">{count}<span className="sr-only"> new</span></span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** A menu at the side on a computer. On a phone, the main pages are at the bottom and the rest is behind "Menu". */
export function AppShell({ name, brand, person, groups, main, children }: {
  name: string; brand: ReactNode; person: ReactNode; groups: NavGroup[]; main: NavLink[]; children: ReactNode;
}) {
  const menu = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const isCurrent = useCurrent(groups[0].links[0].href);
  const hasNew = groups.some(({ links }) => links.some(({ count }) => count));
  const close = () => menu.current?.close();
  // Also closes it after the browser's back button.
  useEffect(() => menu.current?.close(), [pathname]);

  return (
    <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] print:block">
      <aside className="sticky top-0 hidden h-dvh flex-col bg-pine-900 text-white lg:flex print:hidden">
        <div className="p-4">{brand}</div>
        <div className="flex-1 overflow-y-auto px-3 pb-4 [scrollbar-color:var(--color-pine-700)_transparent] [scrollbar-width:thin]">
          <GroupedLinks name={name} groups={groups} />
        </div>
        <div className="border-t border-pine-800 p-4">{person}</div>
      </aside>

      <header className="bg-pine-900 px-4 py-2.5 text-white lg:hidden print:hidden">{brand}</header>
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 pt-6 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-12 print:p-0">{children}</main>

      <nav
        aria-label="Main pages"
        className="fixed inset-x-0 bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
      >
        {main.map(({ href, label }) => {
          const Icon = icons[label];
          return (
            <Link
              key={href} href={href} aria-current={isCurrent(href) ? "page" : undefined}
              className="group flex min-h-16 flex-col items-center justify-center gap-1 text-xs text-stone-600 aria-[current=page]:font-semibold aria-[current=page]:text-pine-900"
            >
              <span className="grid h-7 w-12 place-items-center rounded-full group-aria-[current=page]:bg-marigold-200"><Icon aria-hidden className="size-5" /></span>
              {label}
            </Link>
          );
        })}
        <button type="button" onClick={() => menu.current?.showModal()} className="flex min-h-16 flex-col items-center justify-center gap-1 text-xs text-stone-600">
          <span className="relative grid h-7 w-12 place-items-center">
            <Menu aria-hidden className="size-5" />
            {hasNew && <span aria-hidden className="absolute top-0.5 right-2.5 size-2.5 rounded-full bg-marigold-500 ring-2 ring-white" />}
          </span>
          Menu
        </button>
      </nav>

      <dialog
        ref={menu} aria-label="Menu"
        // A press beside the menu lands on the dialog itself.
        onClick={(event) => event.target === event.currentTarget && close()}
        className="mr-0 ml-auto h-dvh max-h-none w-80 max-w-[88vw] bg-pine-900 text-white backdrop:bg-pine-950/60 lg:hidden"
      >
        <div className="flex min-h-full flex-col p-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">{person}</div>
            <button type="button" onClick={close} aria-label="Close the menu" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-pine-800">
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <GroupedLinks name={name} groups={groups} onChoose={close} />
        </div>
      </dialog>
    </div>
  );
}
