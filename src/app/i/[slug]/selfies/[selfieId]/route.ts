import { eq } from "drizzle-orm";
import { asUser } from "@/db";
import { selfies } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";

/** The database returns the photo only to its person and to those who approve it. */
export async function GET(_request: Request, { params }: RouteContext<"/i/[slug]/selfies/[selfieId]">) {
  const { slug, selfieId } = await params;
  const { user } = await requireInstitute(slug);
  requireId(selfieId);
  const [photo] = await asUser(user.id, (tx) => tx.select({ image: selfies.image }).from(selfies).where(eq(selfies.id, selfieId)));
  if (!photo) return new Response(null, { status: 404 });
  return new Response(photo.image, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "Content-Disposition": "inline" },
  });
}
