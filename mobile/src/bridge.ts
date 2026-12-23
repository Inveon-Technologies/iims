/** What a page may ask of the app. */
export type Call =
  | { id: number; name: "scan" | "openSettings" }
  | { id: number; name: "fingerprint"; request: { challenge: string; key?: string } }
  | { id: number; name: "notifications"; request: { ask: boolean } }
  | { id: number; name: "print"; request: { html: string } }
  | { id: number; name: "open"; request: { url: string } }
  | { id: number; name: "file"; request: { name: string; data: string } };

export type Answer = { id: number; value?: unknown; error?: string };

const isText = (value: unknown) => typeof value === "string";
const KEY = /^app:[0-9a-f-]{36}$/;
const checks: Record<Call["name"], (request: Record<string, unknown>) => boolean> = {
  scan: () => true,
  openSettings: () => true,
  fingerprint: ({ challenge, key }) => isText(challenge) && (key === undefined || (isText(key) && KEY.test(key as string))),
  notifications: ({ ask }) => typeof ask === "boolean",
  print: ({ html }) => isText(html),
  open: ({ url }) => isText(url),
  file: ({ name, data }) => isText(name) && isText(data),
};

/** Reads a message from the page, or gives null when it is not one of ours. */
export function readCall(text: string): Call | null {
  try {
    const call = JSON.parse(text);
    if (typeof call?.id !== "number" || !Object.hasOwn(checks, call.name)) return null;
    return checks[call.name as Call["name"]](call.request ?? {}) ? call : null;
  } catch {
    return null;
  }
}
