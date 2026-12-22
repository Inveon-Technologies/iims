import { sql } from "drizzle-orm";
import { databases } from "@/db";

export const dynamic = "force-dynamic";

/** For uptime monitors: 200 when the app can reach the database with both users, else 503. */
export async function GET() {
  try {
    const { app, auth } = databases();
    await Promise.all([app.execute(sql`select 1`), auth.execute(sql`select 1`)]);
    return Response.json({ status: "ok" });
  } catch (error) {
    console.error(JSON.stringify({ level: "error", message: "Health check failed", cause: String(error) }));
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
