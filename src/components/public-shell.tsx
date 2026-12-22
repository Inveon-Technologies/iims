import type { ReactNode } from "react";
import type { PublicForm } from "@/lib/public-form";

export function PublicShell({ form, title, children }: { form: PublicForm; title: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-md bg-(--brand) font-semibold text-white"
          style={{ "--brand": form.brand_color } as React.CSSProperties}
        >
          {form.institute_name.charAt(0).toUpperCase()}
        </span>
        <div>
          <p className="font-semibold">{form.institute_name}</p>
          <p className="text-sm text-stone-600">{form.branch_name}</p>
        </div>
      </div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </main>
  );
}
