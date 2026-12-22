import Link from "next/link";
import { Button, ButtonLink } from "./ui";

export const PAGE_SIZE = 50;

export const readPage = (value: unknown) => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && page < 10_000 ? page : 1;
};

export const readText = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 100) : "");

/** Matches text anywhere, with the search signs of SQL taken literally. */
export const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export function Search({ label, value, keep = {} }: { label: string; value: string; keep?: Record<string, string> }) {
  return (
    <form role="search" className="mb-4 flex gap-2">
      {Object.entries(keep).map(([name, kept]) => (
        <input key={name} type="hidden" name={name} value={kept} />
      ))}
      <input
        type="search"
        name="q"
        aria-label={label}
        placeholder={label}
        defaultValue={value}
        className="min-h-11 w-full max-w-sm rounded-lg border border-stone-400 bg-white px-3 text-base hover:border-stone-500"
      />
      <Button variant="secondary">Search</Button>
    </form>
  );
}

export function Tabs({ label, items }: { label: string; items: { href: string; label: string; current: boolean }[] }) {
  return (
    <nav aria-label={label} className="mb-4 flex flex-wrap gap-2">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.current ? "page" : undefined}
          className="inline-flex min-h-11 items-center rounded-full border border-stone-300 bg-white px-4 text-sm font-medium transition-colors hover:border-stone-400 aria-[current=page]:border-pine-900 aria-[current=page]:bg-pine-900 aria-[current=page]:text-white"
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function Pages({ page, hasMore, query = {} }: { page: number; hasMore: boolean; query?: Record<string, string> }) {
  if (page === 1 && !hasMore) return null;
  const href = (to: number) => `?${new URLSearchParams({ ...query, page: String(to) })}`;
  return (
    <div className="mt-4 flex gap-3">
      {page > 1 && <ButtonLink href={href(page - 1)} variant="secondary">Previous</ButtonLink>}
      {hasMore && <ButtonLink href={href(page + 1)} variant="secondary">Next</ButtonLink>}
    </div>
  );
}
