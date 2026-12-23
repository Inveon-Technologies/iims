import { and, eq } from "drizzle-orm";
import { asUser } from "@/db";
import { questionPictures } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";

/** The database returns a picture only to staff, and to students who got the question. */
export async function GET(_request: Request, { params }: RouteContext<"/i/[slug]/questions/pictures/[pictureId]">) {
  const { slug, pictureId } = await params;
  const { user, institute } = await requireInstitute(slug);
  requireId(pictureId);
  const [picture] = await asUser(user.id, (tx) =>
    tx
      .select({ content: questionPictures.content })
      .from(questionPictures)
      .where(and(eq(questionPictures.id, pictureId), eq(questionPictures.instituteId, institute.id))),
  );
  if (!picture) return new Response(null, { status: 404 });
  return new Response(picture.content, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
