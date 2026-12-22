import type { ConfirmMethod } from "@/db/schema";
import { confirmLabels, flagLabels, formatDistance } from "@/lib/attendance";
import { Badge } from "./ui";

type Props = { slug: string; selfieId: string | null; method: ConfirmMethod; distanceM: number | null; flags: string[]; name: string };

/** The photo, the way someone confirmed, and anything unusual about it. */
export function Evidence({ slug, selfieId, method, distanceM, flags, name }: Props) {
  return (
    <div className="flex items-center gap-3">
      {selfieId && (
        <a href={`/i/${slug}/selfies/${selfieId}`} target="_blank" className="shrink-0">
          {/* The photo needs the reader's own sign-in, so it cannot go through an image service. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/i/${slug}/selfies/${selfieId}`} alt={`Selfie of ${name}`} width={56} height={56} loading="lazy" className="size-14 rounded-md object-cover" />
        </a>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-stone-600">
        <span>
          {confirmLabels[method]}
          {distanceM !== null && `, ${formatDistance(distanceM)} from the branch`}
        </span>
        {flags.map((flag) => (
          <Badge key={flag} tone="alert">{flagLabels[flag] ?? flag}</Badge>
        ))}
      </div>
    </div>
  );
}
