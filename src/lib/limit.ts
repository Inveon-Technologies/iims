const seen = new Map<string, number[]>();
const WINDOW_MS = 10 * 60_000;

/**
 * True when one address has done something too often in the last ten minutes. It is kept
 * in memory, so it slows a script down but is not a strict limit. The database has its own.
 */
export function tooOften(key: string, limit: number, now = Date.now()) {
  if (seen.size > 10_000) seen.clear();
  const recent = (seen.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  seen.set(key, [...recent, now]);
  return recent.length >= limit;
}
