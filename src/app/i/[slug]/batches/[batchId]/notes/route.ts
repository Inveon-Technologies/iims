import { sql } from "drizzle-orm";
import { z } from "zod";
import { asUser } from "@/db";
import { requireId, requireInstitute } from "@/lib/access";
import { isOwnSite, receiveFile, refuseFile } from "@/lib/received-file";
import { rejected } from "@/lib/rejected";

/** Shares one file with a batch as a note. Its title is the name of the file. */
export async function POST(request: Request, { params }: RouteContext<"/i/[slug]/batches/[batchId]/notes">) {
  if (!isOwnSite(request)) return refuseFile("This request came from another site.", 403);
  const { slug, batchId } = await params;
  const { user } = await requireInstitute(slug);
  requireId(batchId);
  const topicId = z.uuid().safeParse(new URL(request.url).searchParams.get("topicId")).data ?? null;
  const file = await receiveFile(request);
  if (typeof file === "string") return refuseFile(file);
  const title = file.name.replace(/\.[^.]*$/, "").trim();
  try {
    await asUser(user.id, (tx) =>
      tx.execute(sql`select add_note_file(${batchId}, ${topicId}, ${title.length < 2 ? "File" : title}, ${file.name}, ${file.kind}, ${file.content})`),
    );
  } catch (error) {
    return refuseFile(rejected(error, {}).error!);
  }
  return Response.json({}, { status: 201 });
}
