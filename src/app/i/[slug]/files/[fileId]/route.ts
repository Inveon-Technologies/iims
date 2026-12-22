import { and, eq } from "drizzle-orm";
import { asUser } from "@/db";
import { assignmentFiles } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";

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
  if (!file) return new Response(null, { status: 404 });
  const isPdf = file.kind === "pdf";
  // The star form carries names in any language. A PDF is saved, never run inside this site.
  const name = encodeURIComponent(file.name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
  return new Response(file.content, {
    headers: {
      "Content-Type": isPdf ? "application/pdf" : "image/jpeg",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `${isPdf ? "attachment" : "inline"}; filename*=UTF-8''${name}`,
    },
  });
}
