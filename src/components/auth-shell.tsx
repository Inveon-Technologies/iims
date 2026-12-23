import Link from "next/link";
import type { ReactNode } from "react";
import { CampusArt } from "./campus-art";

export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[5fr_6fr] lg:grid-rows-1">
      <div className="relative isolate h-44 overflow-hidden bg-pine-900 text-white lg:h-auto">
        <CampusArt className="absolute inset-x-0 bottom-0 -z-10 h-full w-full lg:h-3/5" />
        <Link href="/" className="inline-flex min-h-11 items-center px-4 py-3 text-lg font-bold focus-visible:outline-marigold-500 lg:px-10 lg:py-8">
          <span className="leading-tight">
            IIMS <span className="hidden text-sm font-normal text-stone-100 lg:block">Inveon Institute Management System</span>
          </span>
        </Link>
        <p className="hidden max-w-md px-10 text-4xl leading-[1.1] font-bold tracking-tight text-balance lg:block">
          Classes, fees and attendance of every branch, in one place.
        </p>
      </div>
      <main className="mx-auto flex w-full max-w-md flex-col px-4 py-8 lg:justify-center lg:py-12">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{title}</h1>
        {children}
      </main>
    </div>
  );
}
