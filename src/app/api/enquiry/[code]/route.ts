import { sql } from "drizzle-orm";
import { asVisitor } from "@/db";
import { databaseError } from "@/db/as-user";
import { env } from "@/lib/env";
import { enquiryForm } from "@/lib/forms";
import { tooOften } from "@/lib/limit";
import { findPublicForm } from "@/lib/public-form";

const MAX_BYTES = 20_000;
// Nobody is signed in here, so any website may call it. The code is as public as the form itself.
const open = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST" };
const answer = (status: number, body: object) => Response.json(body, { status, headers: open });

const problems: Record<string, [number, string]> = {
  form_not_open: [404, "This form is closed or does not exist."],
  form_too_busy: [429, "Too many enquiries in one hour. Try again later."],
  course_not_open: [400, "This course is closed."],
};

export const OPTIONS = () => new Response(null, { status: 204, headers: open });

/** Takes an enquiry from the institute's own website, as a plain web form or as JSON. */
export async function POST(request: Request, { params }: RouteContext<"/api/enquiry/[code]">) {
  const { code } = await params;
  const address = request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  // The server of a website sends for all of its visitors, so this is higher than for one person.
  if (tooOften(`enquiry-api:${address}`, 120)) return answer(429, { error: "Too many calls. Try again in a few minutes." });
  const text = await request.text();
  if (text.length > MAX_BYTES) return answer(413, { error: "This is too long." });
  const isJson = (request.headers.get("content-type") ?? "").includes("json");
  let sent: Record<string, unknown>;
  try {
    sent = isJson ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text));
  } catch {
    return answer(400, { error: "This is not JSON." });
  }
  const get = (name: string) => (["string", "number"].includes(typeof sent?.[name]) ? String(sent[name]) : "");
  const thanks = () => (isJson ? answer(201, { ok: true }) : Response.redirect(`${env().APP_URL}/enquire/${encodeURIComponent(code)}/thanks`, 303));
  // People cannot see this field on a page, so only a script fills it in.
  if (get("website")) return thanks();

  const form = await findPublicForm(code);
  if (!form) return answer(404, { error: problems.form_not_open[1] });
  const course = form.courses.find(({ name }) => name.toLowerCase() === get("course").trim().toLowerCase());
  const parsed = enquiryForm.safeParse({
    name: get("name"), phone: get("phone"), email: get("email"), courseId: course?.id ?? "", offersOk: get("offers") === "yes" ? "on" : undefined,
    // A course that is not on the list is still worth knowing when someone calls back.
    message: [get("message"), !course && get("course") && `Course: ${get("course")}`].filter(Boolean).join("\n"),
  });
  if (!parsed.success) {
    return answer(400, { error: "Some fields are wrong.", fields: Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])) });
  }
  const { name, phone, email, courseId, message, offersOk } = parsed.data;
  try {
    await asVisitor((tx) => tx.execute(sql`select submit_enquiry(${code}, ${name}, ${phone}, ${email}, ${courseId}::uuid, ${message}, false, ${offersOk})`));
  } catch (error) {
    const problem = problems[databaseError(error)?.message ?? ""];
    if (!problem) throw error;
    return answer(problem[0], { error: problem[1] });
  }
  return thanks();
}
