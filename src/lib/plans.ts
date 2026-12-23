/** The limits of a plan besides its students, in words. Nothing when it has none. */
export function planLimits({ branchLimit, storageGb }: { branchLimit: number | null; storageGb: number | null }) {
  const parts = [branchLimit && (branchLimit === 1 ? "1 branch" : `${branchLimit} branches`), storageGb && `${storageGb} GB for files`].filter(Boolean);
  return parts.join(" and ");
}

export const gigabytes = (bytes: number) => (bytes / 1024 ** 3).toLocaleString("en-IN", { maximumFractionDigits: 2 });
