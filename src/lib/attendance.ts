import type { ConfirmMethod } from "@/db/schema";

export const flagLabels: Record<string, string> = {
  far: "Far from the branch",
  no_location: "Location not shared",
  late: "Late",
  new_phone: "New phone",
};
export const confirmLabels: Record<ConfirmMethod, string> = {
  selfie: "Selfie",
  fingerprint: "Fingerprint",
  manual: "Marked by staff",
  machine: "Fingerprint machine",
};

export const formatDistance = (metres: number) => (metres < 1000 ? `${metres} m` : `${(metres / 1000).toFixed(1)} km`);

/** Whole minutes between paired start and finish times. A start without a finish counts for nothing. */
export function workedMinutes(punches: { kind: "in" | "out"; punchedAt: Date }[]) {
  let start: Date | null = null;
  let total = 0;
  for (const punch of [...punches].sort((a, b) => a.punchedAt.getTime() - b.punchedAt.getTime())) {
    if (punch.kind === "in") start ??= punch.punchedAt;
    else if (start) {
      total += Math.floor((punch.punchedAt.getTime() - start.getTime()) / 60_000);
      start = null;
    }
  }
  return total;
}

export const formatMinutes = (minutes: number) => `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
