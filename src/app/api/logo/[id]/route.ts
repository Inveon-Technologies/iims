import { sql } from "drizzle-orm";
import { z } from "zod";
import { asVisitor } from "@/db";

/** Logos are public, because enquiry and course pages show them to everyone. */
export async function GET(_request: Request, { params }: RouteContext<"/api/logo/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const { rows } = await asVisitor((tx) => tx.execute<{ type: string; data: Buffer }>(sql`select * from get_logo(${id})`));
  if (!rows[0]) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(rows[0].data), {
    headers: { "Content-Type": rows[0].type, "Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'" },
  });
}
