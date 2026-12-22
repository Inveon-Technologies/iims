"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function InstituteNav({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Institute" className="-mb-px flex w-full gap-5 overflow-x-auto">
      {links.map(({ href, label }, index) => {
        // The first link is the overview, whose address is the start of all the others.
        const current = index === 0 ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className="flex min-h-11 items-center border-b-2 border-transparent text-sm text-stone-600 hover:text-stone-900 aria-[current=page]:border-teal-700 aria-[current=page]:font-medium aria-[current=page]:text-stone-900"
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
