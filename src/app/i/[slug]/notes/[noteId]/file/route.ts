import { and, eq } from "drizzle-orm";
import { asUser } from "@/db";
import { batchNotes, noteFiles } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { sendFile } from "@/lib/received-file";

/** The database returns a file only to those who may see its note. */
export async function GET(_request: Request, { params }: RouteContext<"/i/[slug]/notes/[noteId]/file">) {
  const { slug, noteId } = await params;
  const { user, institute } = await requireInstitute(slug);
  requireId(noteId);
  const [file] = await asUser(user.id, (tx) =>
    tx
      .select({ name: batchNotes.fileName, kind: noteFiles.kind, content: noteFiles.content })
      .from(noteFiles)
      .innerJoin(batchNotes, eq(batchNotes.id, noteFiles.noteId))
      .where(and(eq(noteFiles.noteId, noteId), eq(noteFiles.instituteId, institute.id), eq(batchNotes.isActive, true))),
  );
  return file ? sendFile({ ...file, name: file.name ?? "File" }) : new Response(null, { status: 404 });
}
