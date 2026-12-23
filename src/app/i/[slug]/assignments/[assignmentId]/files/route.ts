import { sql } from "drizzle-orm";
import { asUser } from "@/db";
import { requireId, requireInstitute } from "@/lib/access";
import { refused } from "@/lib/assignments";
import { isOwnSite, receiveFile, refuseFile } from "@/lib/received-file";

/** Receives one file at a time, so that a lost connection costs a phone only one photo. */
export async function POST(request: Request, { params }: RouteContext<"/i/[slug]/assignments/[assignmentId]/files">) {
  if (!isOwnSite(request)) return refuseFile("This request came from another site.", 403);
  const { slug, assignmentId } = await params;
  const { user } = await requireInstitute(slug);
  requireId(assignmentId);
  const file = await receiveFile(request);
  if (typeof file === "string") return refuseFile(file);
  try {
    await asUser(user.id, (tx) => tx.execute(sql`select add_assignment_file(${assignmentId}, ${file.name}, ${file.kind}, ${file.content})`));
  } catch (error) {
    return refuseFile(refused(error).error!);
  }
  return Response.json({}, { status: 201 });
}
