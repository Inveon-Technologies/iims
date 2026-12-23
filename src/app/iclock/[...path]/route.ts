import { sql } from "drizzle-orm";
import { asVisitor } from "@/db";
import { readPunches, welcome } from "@/lib/machines";
import { logError } from "@/lib/log-error";

// The address is fixed in the machines themselves. They sign in with nothing but their serial number,
// so what they send always waits for a person's approval.
const MAX_BYTES = 1_000_000;

/** Older machines cannot read an answer without its length. */
const say = (text: string, status = 200) =>
  new Response(text, {
    status,
    headers: { "Content-Type": "text/plain", "Content-Length": String(Buffer.byteLength(text)), "Cache-Control": "no-store" },
  });
const unknown = () => say("Unknown machine", 403);

async function read(request: Request, params: Promise<{ path: string[] }>) {
  const query = new URL(request.url).searchParams;
  return {
    what: (await params).path.join("/").toLowerCase().replace(/\.aspx$/, ""),
    serial: /^[A-Za-z0-9_-]{5,40}$/.exec(query.get("SN") ?? "")?.[0],
    table: (query.get("table") ?? "").toUpperCase(),
  };
}

async function isKnown(serial: string) {
  const { rows } = await asVisitor((tx) => tx.execute<{ known: boolean }>(sql`select machine_seen(${serial}) as known`));
  return rows[0].known;
}

export async function GET(request: Request, { params }: RouteContext<"/iclock/[...path]">) {
  const { what, serial } = await read(request, params);
  if (!serial || !(await isKnown(serial))) return unknown();
  return say(what === "cdata" ? welcome(serial) : "OK");
}

export async function POST(request: Request, { params }: RouteContext<"/iclock/[...path]">) {
  const { what, serial, table } = await read(request, params);
  if (!serial || !(await isKnown(serial))) return unknown();
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return say("Too large", 413);
  // Photos, prints and settings of the machine are not wanted here. They are answered and dropped.
  if (what !== "cdata" || table !== "ATTLOG") return say("OK");
  const { count, punches } = readPunches(await request.text());
  try {
    if (punches.length > 0) await asVisitor((tx) => tx.execute(sql`select receive_punches(${serial}, ${JSON.stringify(punches)})`));
  } catch (error) {
    logError("The times of a machine could not be saved", error);
    // The machine keeps them and tries again.
    return say("Try again", 500);
  }
  return say(`OK: ${count}`);
}
