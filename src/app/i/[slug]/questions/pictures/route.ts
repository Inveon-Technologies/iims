import { randomUUID } from "node:crypto";
import { asUser } from "@/db";
import { questionPictures } from "@/db/schema";
import { requireStaff } from "@/lib/access";
import { env } from "@/lib/env";

const MAX_BYTES = 1024 * 1024;
const refuse = (error: string, status = 400) => Response.json({ error }, { status });

/** The browser has already redrawn the picture as a JPEG. */
export async function POST(request: Request, { params }: RouteContext<"/i/[slug]/questions/pictures">) {
  if (request.headers.get("origin") !== new URL(env().APP_URL).origin) return refuse("This request came from another site.", 403);
  const { user, institute } = await requireStaff((await params).slug);
  const length = Number(request.headers.get("content-length"));
  if (!(length > 0 && length <= MAX_BYTES)) return refuse("This picture is too large.");
  const content = Buffer.from(await request.arrayBuffer());
  if (content.length < 100 || !content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return refuse("Choose a picture.");
  const id = randomUUID();
  await asUser(user.id, (tx) => tx.insert(questionPictures).values({ id, instituteId: institute.id, content, createdBy: user.id }));
  return Response.json({ id }, { status: 201 });
}
