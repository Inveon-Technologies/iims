import { sql } from "drizzle-orm";
import { asUser } from "@/db";
import type { FileKind } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { refused } from "@/lib/assignments";
import { env } from "@/lib/env";
import { MAX_FILE_BYTES } from "@/lib/file-limits";

const kinds: Record<string, FileKind> = { "application/pdf": "pdf", "image/jpeg": "jpeg" };
const refuse = (error: string, status = 400) => Response.json({ error }, { status });

/** Receives one file at a time, so that a lost connection costs a phone only one photo. */
export async function POST(request: Request, { params }: RouteContext<"/i/[slug]/assignments/[assignmentId]/files">) {
  // Server actions check this themselves. A route has to do it on its own.
  if (request.headers.get("origin") !== new URL(env().APP_URL).origin) return refuse("This request came from another site.", 403);
  const { slug, assignmentId } = await params;
  const { user } = await requireInstitute(slug);
  requireId(assignmentId);
  const kind = kinds[request.headers.get("content-type") ?? ""];
  if (!kind) return refuse("Use photos or PDF files.");
  const length = Number(request.headers.get("content-length"));
  if (!(length > 0 && length <= MAX_FILE_BYTES)) return refuse("Use files up to 5 MB.");
  const content = Buffer.from(await request.arrayBuffer());
  const isPdf = content.subarray(0, 5).toString("latin1") === "%PDF-";
  const isJpeg = content.length > 100 && content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (kind === "pdf" ? !isPdf || content.length < 100 : !isJpeg) return refuse("This file is damaged or not what its name says.");
  const name = (new URL(request.url).searchParams.get("name") ?? "").replace(/\p{C}/gu, "").trim().slice(0, 200) || "File";
  try {
    await asUser(user.id, (tx) => tx.execute(sql`select add_assignment_file(${assignmentId}, ${name}, ${kind}, ${content})`));
  } catch (error) {
    return refuse(refused(error).error!);
  }
  return Response.json({}, { status: 201 });
}
