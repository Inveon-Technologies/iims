import { eq } from "drizzle-orm";
import { renderSVG } from "uqr";
import { asUser } from "@/db";
import { classSessions } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { env } from "@/lib/env";
import { currentCode, type Place } from "@/lib/live-code";

/** The QR code of this moment, for the screen that shows it. Only people who run the class or branch get it. */
export async function GET(_request: Request, { params }: RouteContext<"/i/[slug]/code/[kind]/[id]">) {
  const { slug, kind, id } = await params;
  const { user, canManageBranch, teacherBranchIds } = await requireInstitute(slug);
  requireId(id);
  const none = new Response(null, { status: 404 });
  if (kind === "class") {
    const [session] = await asUser(user.id, (tx) => tx.select().from(classSessions).where(eq(classSessions.id, id)));
    // Someone who sees a class as a teacher of its branch is one of its teachers.
    if (!session || session.closedAt || !(canManageBranch(session.branchId) || teacherBranchIds.includes(session.branchId))) return none;
  } else if (kind !== "branch" || !canManageBranch(id)) {
    return none;
  }
  const place: Place = { kind, id };
  const link = `${env().APP_URL}/i/${slug}/attend/${kind}/${id}?c=${currentCode(env().AUTH_SECRET, place)}`;
  return Response.json({ svg: renderSVG(link, { border: 2 }), link }, { headers: { "Cache-Control": "no-store" } });
}
