import { env } from "@/lib/env";
import { APP_PATHS } from "@/lib/app-links";

/** Lets iPhones open links to this site in our app. */
export function GET() {
  const { APPLE_TEAM_ID, APP_ID } = env();
  if (!APPLE_TEAM_ID) return new Response(null, { status: 404 });
  return Response.json({
    applinks: { details: [{ appIDs: [`${APPLE_TEAM_ID}.${APP_ID}`], components: APP_PATHS.map((path) => ({ "/": `${path}*` })) }] },
  });
}
export const dynamic = "force-dynamic";
