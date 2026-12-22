"use server";

import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { asVisitor } from "@/db";
import { databaseError } from "@/db/as-user";
import { enquiryForm, formValues, invalid, type FormState } from "@/lib/forms";
import { tooOften } from "@/lib/limit";

const problems: Record<string, string> = {
  form_not_open: "This form is closed. Please contact the institute directly.",
  form_too_busy: "We are getting many enquiries right now. Please try again in an hour.",
  course_not_open: "This course is no longer available. Please choose another one.",
};

export async function sendEnquiry(
  code: string,
  fromQr: boolean,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const values = formValues(form);
  const thanks = `/enquire/${encodeURIComponent(code)}/thanks`;
  // People cannot see this field, so only a script fills it in.
  if (values.website) redirect(thanks);

  const parsed = enquiryForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  // Many visitors can share one address, such as the institute's own wifi.
  const address = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  if (tooOften(`enquiry:${address}`, 30)) return { error: "Please wait a few minutes and try again.", values };

  const { name, phone, email, courseId, message, offersOk } = parsed.data;
  try {
    await asVisitor((tx) =>
      tx.execute(
        sql`select submit_enquiry(${code}, ${name}, ${phone}, ${email}, ${courseId}::uuid, ${message}, ${fromQr === true}, ${offersOk})`,
      ),
    );
  } catch (error) {
    const problem = problems[databaseError(error)?.message ?? ""];
    if (!problem) throw error;
    return { error: problem, values };
  }
  redirect(thanks);
}
