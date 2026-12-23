/** Rules about addresses: what the app shows itself, and what it hands to the phone. */

/** The site's address from what someone typed, or null when it is not one. */
export function siteFrom(typed: string, allowHttp = false): string | null {
  const text = typed.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    const isFine = url.protocol === "https:" || (allowHttp && url.protocol === "http:");
    return isFine && /^[a-z0-9.-]+$/i.test(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}

/** The part after the site's name, or null when the address belongs to another site. */
export function pathOn(site: string, address: string): string | null {
  try {
    const url = new URL(address);
    return url.origin === site ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}

/** A path sent with a notification. Anything that could lead to another site is refused. */
export function safePath(site: string, path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/")) return null;
  try {
    return pathOn(site, new URL(path, site).href);
  } catch {
    return null;
  }
}

/** Where a scanned code leads. Only the codes for attendance count, so a stranger's code opens nothing. */
export function scannedPath(site: string, text: string): string | null {
  const path = pathOn(site, text.trim());
  return path && /^\/i\/[^/]+\/attend\//.test(path) ? path : null;
}

export type Destination = "here" | "payment" | "phone";

/**
 * Payment pages open in a browser sheet above the app, where UPI apps can be started. Everything else that is
 * not ours, such as Zoom, WhatsApp, a phone number or an email address, goes to the app that the phone has for it.
 */
export function destinationOf(site: string, address: string): Destination {
  if (address === "about:blank" || pathOn(site, address) !== null) return "here";
  try {
    const { protocol, hostname } = new URL(address);
    if (protocol === "https:" && /(^|\.)(razorpay\.com|rzp\.io)$/.test(hostname)) return "payment";
  } catch {
    // Not an address that this app knows. The phone may.
  }
  return "phone";
}

/** A photo or file fills the screen and has no way back of its own. */
export const isBareFile = (path: string) => /^\/i\/[^/]+\/(files|selfies)\//.test(path);
