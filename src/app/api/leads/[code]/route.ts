import { sql } from "drizzle-orm";
import { asVisitor } from "@/db";
import { env } from "@/lib/env";
import { logError } from "@/lib/log-error";
import { isSameWord, isSigned, readEvents } from "@/lib/meta";
import { unseal } from "@/lib/seal";

const MAX_BYTES = 3_000_000;

const findHook = async (code: string) => {
  const { rows } = await asVisitor((tx) =>
    tx.execute<{ verify_token: string; sealed: string | null }>(sql`select * from get_lead_hook(${code})`),
  );
  return rows[0];
};

/** Meta opens this address once, when someone enters it in the settings of the app. */
export async function GET(request: Request, { params }: RouteContext<"/api/leads/[code]">) {
  const hook = await findHook((await params).code);
  const query = new URL(request.url).searchParams;
  if (!hook || query.get("hub.mode") !== "subscribe" || !isSameWord(query.get("hub.verify_token") ?? "", hook.verify_token)) {
    return new Response("Not allowed", { status: 403 });
  }
  return new Response(query.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
}

/** Meta calls this for every new lead and message. It tries again later unless the answer is 200. */
export async function POST(request: Request, { params }: RouteContext<"/api/leads/[code]">) {
  const { code } = await params;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response("Too large", { status: 413 });
  const hook = await findHook(code);
  const secret = hook?.sealed && unseal(env().AUTH_SECRET, hook.sealed);
  if (!secret) return new Response("Not allowed", { status: 403 });
  const body = Buffer.from(await request.arrayBuffer());
  if (!isSigned(body, request.headers.get("x-hub-signature-256"), secret)) return new Response("Not allowed", { status: 403 });
  try {
    const events = readEvents(JSON.parse(body.toString("utf8")));
    if (events.length > 0) await asVisitor((tx) => tx.execute(sql`select receive_leads(${code}, ${JSON.stringify(events)})`));
  } catch (error) {
    logError("A call from Meta could not be read", error);
    return new Response("Try again", { status: 500 });
  }
  return new Response("OK");
}
