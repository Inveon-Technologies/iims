import { and, eq } from "drizzle-orm";
import { asUser } from "@/db";
import { assignmentFiles } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { sendFile } from "@/lib/received-file";

/** The database returns a file only to those who may see its assignment or its work. */
export async function GET(_request: Request, { params }: RouteContext<"/i/[slug]/files/[fileId]">) {
  const { slug, fileId } = await params;
  const { user, institute } = await requireInstitute(slug);
  requireId(fileId);
  const [file] = await asUser(user.id, (tx) =>
    tx
      .select({ name: assignmentFiles.name, kind: assignmentFiles.kind, content: assignmentFiles.content })
      .from(assignmentFiles)
      .where(and(eq(assignmentFiles.id, fileId), eq(assignmentFiles.instituteId, institute.id))),
  );
  return file ? sendFile(file) : new Response(null, { status: 404 });
}
