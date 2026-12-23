"use server";

import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db";
import { databaseError } from "@/db/as-user";
import { getUser, requireUser } from "@/lib/access";
import { formValues, type FormState } from "@/lib/forms";

const tokenShape = z.string().regex(/^Expo(nent)?PushToken\[[^\]]{1,200}\]$/);

/** Called by the phone app each time it opens, so it stays quiet when nobody is signed in. */
export async function savePushDevice(token: string, platform: "android" | "ios") {
  const user = await getUser();
  const known = z.object({ token: tokenShape, platform: z.enum(["android", "ios"]) }).safeParse({ token, platform });
  if (!user || !known.success) return;
  await asUser(user.id, (tx) => tx.execute(sql`select save_push_device(${known.data.token}, ${known.data.platform})`));
}

export async function forgetPushDevice(token: string) {
  const user = await getUser();
  const known = tokenShape.safeParse(token);
  if (!user || !known.success) return;
  await asUser(user.id, (tx) => tx.execute(sql`select forget_push_device(${known.data})`));
}

export async function deleteAccount(_state: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  if (values.email?.trim().toLowerCase() !== user.email.toLowerCase()) {
    return { error: "Check the highlighted field.", fields: { email: "This is not the email of your account." }, values };
  }
  try {
    await asUser(user.id, (tx) => tx.execute(sql`select delete_my_account()`));
  } catch (error) {
    if (databaseError(error)?.message !== "only_owner") throw error;
    return {
      error: "You are the only owner of an institute that others still use. Stop the access of everyone else on its People page first, then delete your account.",
      values,
    };
  }
  redirect("/sign-in?deleted=1");
}
