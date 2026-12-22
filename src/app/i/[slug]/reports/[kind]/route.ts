import { sql } from "drizzle-orm";
import { z } from "zod";
import { asUser } from "@/db";
import { requireManager } from "@/lib/access";
import { toCsv } from "@/lib/csv";
import { isSheet, loadSheet, readMonth, sheets } from "@/lib/exports";
import { today } from "@/lib/teaching";

/** Downloads one sheet, and writes the download in the activity record. */
export async function GET(request: Request, { params }: RouteContext<"/i/[slug]/reports/[kind]">) {
  const { slug, kind } = await params;
  const { user, institute, canManageBranch } = await requireManager(slug);
  if (!isSheet(kind)) return new Response(null, { status: 404 });
  const query = new URL(request.url).searchParams;
  const { date } = today(institute.timezone);
  const month = readMonth(query.get("month"), date);
  const branch = z.uuid().safeParse(query.get("branch")).data;
  if (branch && !canManageBranch(branch)) return new Response(null, { status: 404 });

  const { title, monthly } = sheets[kind];
  const name = monthly ? `${title} ${month}` : title;
  const rows = await asUser(user.id, async (tx) => {
    await tx.execute(sql`select record_export(${institute.id}, ${name})`);
    return loadSheet(tx, kind, {
      instituteId: institute.id, branchId: branch ?? null, month: `${month}-01`, date, timezone: institute.timezone,
    });
  });
  const file = `${name} ${monthly ? "" : date}`.trim().toLowerCase().replace(/\s+/g, "-");
  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
