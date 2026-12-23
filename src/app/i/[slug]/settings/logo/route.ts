import { sql } from "drizzle-orm";
import { asUser } from "@/db";
import { requireOwner } from "@/lib/access";
import { env } from "@/lib/env";
import { MAX_LOGO_BYTES } from "@/lib/logo";

const refuse = (error: string, status = 400) => Response.json({ error }, { status });

/** The browser has already redrawn the picture as a small PNG. Sending nothing removes the logo. */
export async function POST(request: Request, { params }: RouteContext<"/i/[slug]/settings/logo">) {
  if (request.headers.get("origin") !== new URL(env().APP_URL).origin) return refuse("This request came from another site.", 403);
  const { user, institute } = await requireOwner((await params).slug);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_LOGO_BYTES) return refuse("This picture is too large.");
  const data = Buffer.from(await request.arrayBuffer());
  if (data.length > 0 && !data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return refuse("Choose a picture.");
  await asUser(user.id, (tx) => tx.execute(sql`select set_logo(${institute.id}, 'image/png', ${data.length > 0 ? data : null})`));
  return Response.json({});
}
