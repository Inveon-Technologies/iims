import type { ReactNode } from "react";
import type { PublicForm } from "@/lib/public-form";
import { CampusArt } from "./campus-art";
import { Mark } from "./ui";

export function PublicShell({ form, title, children }: { form: Pick<PublicForm, "institute_name" | "brand_color" | "logo"> & { branch_name?: string | null }; title: string; children: ReactNode }) {
  return (
    <>
      <header className="relative isolate h-40 overflow-hidden bg-pine-900"><CampusArt className="absolute inset-0 -z-10 size-full" /></header>
      <main className="mx-auto -mt-8 w-full max-w-xl px-4 pb-12">
        <div className="relative mb-6 flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
          <Mark name={form.institute_name} color={form.brand_color} logo={form.logo} className="size-12 text-xl" />
          <div className="min-w-0">
            <p className="text-lg font-bold break-words">{form.institute_name}</p>
            {form.branch_name && <p className="text-sm text-stone-600">{form.branch_name}</p>}
          </div>
        </div>
        <h1 className="mb-4 text-3xl font-bold tracking-tight">{title}</h1>
        {children}
      </main>
    </>
  );
}
