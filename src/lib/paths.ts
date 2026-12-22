/** Accepts only addresses inside this site, so a crafted link cannot send people elsewhere. */
export function safePath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  try {
    const base = "http://internal.invalid";
    const url = new URL(value, base);
    return url.origin === base ? url.pathname + url.search : fallback;
  } catch {
    return fallback;
  }
}

/** Turns an institute name into the short name used in its address. */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    // Drops accents, so that "é" becomes "e" instead of splitting the word.
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 50)
    .replace(/^-+|-+$/g, "");
  return slug || "institute";
}
