"use server";

import { redirect } from "next/navigation";
import { getUser } from "@/lib/access";
import { buyCourseForm, formValues, invalid, type FormState } from "@/lib/forms";
import { tooOften } from "@/lib/limit";
import { coursePaymentUrl } from "@/lib/online-payments";
import { PaymentProblem } from "@/lib/razorpay";
import { databaseError } from "@/db/as-user";

const noRoom = "The institute cannot take new students at the moment. Please call them.";
const problems: Record<string, string> = {
  course_not_open: "This course is no longer sold here.",
  not_connected: "Online payment is not open yet. Please call the institute to join.",
  other_role: "You already have another role in this branch, or your access was stopped. Please call the institute.",
  already_in: "You are already in this course. Open it from the start page.",
  course_full: "The last place has just been taken.",
  link_in_progress: "Your payment page is already being made. Try again in a minute.",
  student_limit: noRoom,
  subscription_ended: noRoom,
};

export async function buyCourse(slug: string, code: string, _state: FormState, form: FormData): Promise<FormState> {
  const user = await getUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/learn/${slug}/${code}`)}`);
  const values = formValues(form);
  const parsed = buyCourseForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  if (tooOften(`buy:${user.id}`, 20)) return { error: "Please wait a few minutes and try again.", values };
  let url: string;
  try {
    url = await coursePaymentUrl(user.id, code, parsed.data.name, parsed.data.phone);
  } catch (error) {
    const problem = databaseError(error);
    const message = error instanceof PaymentProblem ? error.message
      : problem?.code === "42501" ? "Confirm your email address first. Open the link we sent you." : problems[problem?.message ?? ""];
    if (!message) throw error;
    return { error: message, values };
  }
  redirect(url);
}
