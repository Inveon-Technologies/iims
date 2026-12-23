import Link from "next/link";
import { SignOutButton } from "./auth-forms";

export function PersonCard({ name, note }: { name: string; note?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-marigold-500 font-bold text-pine-950">{name.charAt(0).toUpperCase()}</span>
      <div className="min-w-0 text-sm">
        <p className="truncate font-semibold">{name}</p>
        {note && <p className="truncate text-pine-200">{note}</p>}
        <p className="flex flex-wrap gap-x-4">
          <Link href="/account" className="inline-flex min-h-11 items-center text-pine-200 underline hover:text-white lg:min-h-7">My account</Link>
          <Link href="/account/security" className="inline-flex min-h-11 items-center text-pine-200 underline hover:text-white lg:min-h-7">Sign-in and data</Link>
          <SignOutButton className="text-pine-200 hover:text-white lg:min-h-7" />
        </p>
      </div>
    </div>
  );
}
