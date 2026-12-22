import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** One figure with its name. Use inside a dl. */
export function Stat({ icon: Icon, label, value, note, alert = false }: {
  icon: LucideIcon; label: string; value: ReactNode; note?: string; alert?: boolean;
}) {
  return (
    <section className="flex flex-col rounded-2xl border border-stone-200 bg-white p-4 shadow-card sm:p-5">
      <dt className="flex items-center gap-2.5 text-sm text-stone-600">
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${alert ? "bg-marigold-100 text-marigold-900" : "bg-stone-100 text-teal-800"}`}>
          <Icon aria-hidden className="size-4" />
        </span>
        {label}
      </dt>
      <dd className="mt-auto pt-3 text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{value}</dd>
      {note && <dd className="mt-0.5 text-sm text-stone-600">{note}</dd>}
    </section>
  );
}
