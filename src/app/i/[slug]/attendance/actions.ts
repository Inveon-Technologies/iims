"use server";

import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db";
import { databaseError, type Transaction } from "@/db/as-user";
import {
  attendance, batches, classSessions, memberPhones, memberships, selfies, staffPunches, type PunchKind,
} from "@/db/schema";
import { requireId, requireArea, requireInstitute, requireManager } from "@/lib/access";
import { env } from "@/lib/env";
import { formValues, invalid, leaveForm, punchForm, type FormState } from "@/lib/forms";
import { isValidTicket, type Place } from "@/lib/live-code";
import { checkAppKnown, checkAppSetup, checkKnown, checkSetup, type AppSignature } from "@/lib/phone-lock";
import { rejected } from "@/lib/rejected";

const refresh = (slug: string) => revalidatePath(`/i/${slug}`, "layout");

const messages: Record<string, string> = {
  class_closed: "Attendance for this class is closed. Ask your teacher.",
  not_in_batch: "You are not a student of this batch.",
  attendance_once: "Your attendance for this class is already recorded.",
  already_punched: "This time is already recorded. Scan the code again to see the next step.",
  not_staff: "Only staff record their times here.",
  students_waiting: "Approve or decline everyone who is waiting first.",
  batch_closed: "This batch is closed.",
  leave_changed: "This leave has changed. Reload the page.",
};
/** Words for a refusal from the database, or the error itself when it is not one of ours. */
function explain(error: unknown) {
  const problem = databaseError(error);
  const message = problem && messages[problem.constraint ?? problem.message];
  if (!message) throw error;
  return message;
}

export type Confirmation = {
  selfie?: string;
  setup?: RegistrationResponseJSON;
  known?: AuthenticationResponseJSON;
  /** From the fingerprint lock of our phone app. */
  app?: AppSignature;
  location: { latitude: number; longitude: number; accuracy: number } | null;
};

const locationShape = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy: z.number().nonnegative().transform((value) => Math.min(Math.round(value), 1_000_000)),
  })
  .nullable();
const appShape = z.object({
  id: z.string().regex(/^app:[0-9a-f-]{36}$/),
  publicKey: z.base64url().length(43).optional(),
  signature: z.base64url().length(86),
});
const selfieShape = z.base64().max(200_000);

const activePhone = async (userId: string, membershipId: string) =>
  (
    await asUser(userId, (tx) =>
      tx.select().from(memberPhones).where(and(eq(memberPhones.membershipId, membershipId), eq(memberPhones.isActive, true))),
    )
  )[0];

/** Called from the phone after scanning. `expected` is what a staff member was told they are recording. */
export async function confirmPresence(
  slug: string,
  place: Place,
  membershipId: string,
  ticket: string,
  expected: PunchKind | null,
  sent: Confirmation,
): Promise<{ error?: string; success?: string }> {
  const { user, institute } = await requireInstitute(slug);
  requireId(place.id);
  requireId(membershipId);
  if (!isValidTicket(env().AUTH_SECRET, place, user.id, ticket)) {
    return { error: "This took too long. Scan the code on the screen again." };
  }
  const location = locationShape.safeParse(sent.location).data ?? null;
  const again = { error: "This could not be confirmed. Scan the code and try again." };

  let work: (tx: Transaction, base: { instituteId: string; branchId: string; membershipId: string }) => Promise<{ selfieId?: string }>;
  if (sent.selfie) {
    const photo = selfieShape.safeParse(sent.selfie);
    if (!photo.success) return again;
    const image = new Uint8Array(Buffer.from(photo.data, "base64"));
    if (image.length < 100 || image.length > 150_000 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) return again;
    work = async (tx, base) => {
      const [{ id }] = await tx.insert(selfies).values({ ...base, image }).returning({ id: selfies.id });
      return { selfieId: id };
    };
  } else if (sent.app) {
    const app = appShape.safeParse(sent.app);
    if (!app.success) return again;
    const phone = await activePhone(user.id, membershipId);
    if (phone) {
      if (!checkAppKnown(ticket, app.data, phone)) return again;
      work = async () => ({});
    } else {
      const added = checkAppSetup(ticket, app.data);
      if (!added) return again;
      work = async (tx, base) => {
        await tx.insert(memberPhones).values({ ...base, ...added });
        return {};
      };
    }
  } else if (sent.known) {
    const phone = await activePhone(user.id, membershipId);
    const counter = phone ? await checkKnown(ticket, sent.known, phone) : null;
    if (counter === null) return again;
    work = async (tx) => {
      await tx.update(memberPhones).set({ counter, updatedAt: new Date() }).where(eq(memberPhones.id, phone.id));
      return {};
    };
  } else if (sent.setup) {
    const phone = await checkSetup(ticket, sent.setup);
    if (!phone) return again;
    work = async (tx, base) => {
      await tx.insert(memberPhones).values({ ...base, ...phone });
      return {};
    };
  } else {
    return again;
  }

  try {
    const done = await asUser(user.id, async (tx) => {
      const [member] = await tx
        .select({ branchId: memberships.branchId })
        .from(memberships)
        .where(
          and(
            eq(memberships.id, membershipId), eq(memberships.userId, user.id),
            eq(memberships.instituteId, institute.id), eq(memberships.status, "active"),
          ),
        );
      if (!member?.branchId) return false;
      const base = { instituteId: institute.id, branchId: member.branchId, membershipId };
      const { selfieId } = await work(tx, base);
      const evidence = {
        ...base,
        method: selfieId ? ("selfie" as const) : ("fingerprint" as const),
        selfieId,
        latitude: location?.latitude,
        longitude: location?.longitude,
        accuracyM: location?.accuracy,
      };
      if (place.kind === "branch") {
        if (place.id !== base.branchId || !expected) return false;
        await tx.insert(staffPunches).values({ ...evidence, kind: expected });
        return true;
      }
      const [session] = await tx.select().from(classSessions).where(eq(classSessions.id, place.id));
      if (!session) return false;
      await tx.insert(attendance).values({ ...evidence, batchId: session.batchId, sessionId: session.id });
      return true;
    });
    if (!done) return again;
  } catch (error) {
    return { error: explain(error) };
  }
  // No refresh here: the scanned code is often too old by now, and the page would show that instead of this answer.
  return {
    success: place.kind === "class" ? "You are marked. Your teacher will approve it." : "Your time is recorded and waits for approval.",
  };
}

export async function openClass(slug: string, batchId: string): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  requireId(batchId);
  let id: string | undefined;
  try {
    id = await asUser(user.id, async (tx) => {
      const [batch] = await tx
        .select({ branchId: batches.branchId })
        .from(batches)
        .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
      if (!batch) return;
      const [session] = await tx
        .insert(classSessions)
        .values({ instituteId: institute.id, branchId: batch.branchId, batchId })
        .returning({ id: classSessions.id });
      return session.id;
    });
  } catch (error) {
    // Two people can press the button at the same moment. The page then shows the open class.
    if (databaseError(error)?.constraint !== "class_sessions_batch_id_held_on_key") return { error: explain(error) };
  }
  refresh(slug);
  redirect(`/i/${slug}/batches/${batchId}/attendance${id ? `/${id}` : ""}`);
}

export async function closeClass(slug: string, sessionId: string): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(sessionId);
  try {
    await asUser(user.id, (tx) => tx.update(classSessions).set({ closedAt: new Date() }).where(eq(classSessions.id, sessionId)));
  } catch (error) {
    return { error: explain(error) };
  }
  refresh(slug);
  return {};
}

/** Approves everyone waiting in a class who has nothing unusual. */
export async function approveClear(slug: string, sessionId: string) {
  const { user } = await requireInstitute(slug);
  requireId(sessionId);
  await asUser(user.id, (tx) =>
    tx
      .update(attendance)
      .set({ status: "present" })
      .where(and(eq(attendance.sessionId, sessionId), eq(attendance.status, "waiting"), sql`${attendance.flags} <@ '{late}'`)),
  );
  refresh(slug);
}

/** Marks a student by hand, or decides about one who has scanned. */
export async function markStudent(slug: string, sessionId: string, membershipId: string, status: "present" | "absent") {
  const { user } = await requireInstitute(slug);
  requireId(sessionId);
  requireId(membershipId);
  if (status !== "present" && status !== "absent") return;
  await asUser(user.id, async (tx) => {
    const decided = await tx
      .update(attendance)
      .set({ status })
      .where(and(eq(attendance.sessionId, sessionId), eq(attendance.membershipId, membershipId)))
      .returning({ id: attendance.id });
    if (decided.length > 0) return;
    const [session] = await tx.select().from(classSessions).where(eq(classSessions.id, sessionId));
    if (!session) return;
    const { instituteId, branchId, batchId } = session;
    // Does nothing when the student scanned at this very moment. They then show as waiting.
    await tx
      .insert(attendance)
      .values({ instituteId, branchId, batchId, sessionId, membershipId, method: "manual", status })
      .onConflictDoNothing();
  });
  refresh(slug);
}

export async function decidePunches(slug: string, ids: string[], status: "approved" | "declined") {
  const { user, institute } = await requireArea(slug, "salaries");
  const known = z.array(z.uuid()).min(1).max(500).safeParse(ids);
  if (!known.success || (status !== "approved" && status !== "declined")) return;
  await asUser(user.id, (tx) =>
    tx
      .update(staffPunches)
      .set({ status })
      .where(and(inArray(staffPunches.id, known.data), eq(staffPunches.instituteId, institute.id))),
  );
  refresh(slug);
}

export async function addPunch(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireArea(slug, "salaries");
  const values = formValues(form);
  const parsed = punchForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { membershipId, kind, day, time } = parsed.data;
  try {
    const found = await asUser(user.id, async (tx) => {
      const [member] = await tx
        .select({ branchId: memberships.branchId })
        .from(memberships)
        .where(and(eq(memberships.id, membershipId), eq(memberships.instituteId, institute.id)));
      if (!member?.branchId) return false;
      await tx.insert(staffPunches).values({
        instituteId: institute.id, branchId: member.branchId, membershipId, kind, method: "manual", status: "approved",
        punchedAt: sql`(${`${day} ${time}`}::timestamp at time zone ${institute.timezone})`,
      });
      return true;
    });
    if (!found) return { error: "This person was not found.", values };
  } catch (error) {
    return rejected(error, values, {
      time_not_allowed: ["time", "Choose a time in the last 62 days that has passed."],
      not_staff: ["membershipId", "This person is not active staff."],
    });
  }
  refresh(slug);
  return { success: "Time added." };
}

export async function forgetPhone(slug: string, membershipId: string) {
  const { user, institute } = await requireManager(slug);
  requireId(membershipId);
  await asUser(user.id, (tx) =>
    tx
      .update(memberPhones)
      .set({ isActive: false, updatedAt: new Date() })
      .where(
        and(eq(memberPhones.membershipId, membershipId), eq(memberPhones.instituteId, institute.id), eq(memberPhones.isActive, true)),
      ),
  );
  refresh(slug);
}

export async function askLeave(slug: string, _state: FormState, form: FormData): Promise<FormState> {
  const { user, institute } = await requireInstitute(slug);
  const values = formValues(form);
  const parsed = leaveForm.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { fromOn, toOn, halfDay, reason } = parsed.data;
  try {
    const asked = await asUser(user.id, async (tx) => {
      // Leave counts for the person in the whole institute, whichever branch it is asked in.
      const [member] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(
            eq(memberships.instituteId, institute.id), eq(memberships.userId, user.id), eq(memberships.status, "active"),
            inArray(memberships.role, ["branch_admin", "teacher", "team"]),
          ),
        )
        .orderBy(sql`${memberships.role} <> 'branch_admin'`, asc(memberships.createdAt))
        .limit(1);
      if (!member) return false;
      await tx.execute(sql`select ask_leave(${member.id}, ${fromOn}, ${toOn}, ${halfDay}, ${reason})`);
      return true;
    });
    if (!asked) return { error: "Only staff ask for leave here.", values };
  } catch (error) {
    return rejected(error, values, {
      leave_twice: ["fromOn", "You already asked for leave on one of these days."],
      leave_too_old: ["fromOn", "Choose a day in the last month or later."],
    });
  }
  refresh(slug);
  return { success: "Your request is sent. You see the answer here." };
}

export async function decideLeave(slug: string, id: string, status: "paid" | "unpaid" | "declined" | "withdrawn"): Promise<FormState> {
  const { user } = await requireInstitute(slug);
  requireId(id);
  if (!["paid", "unpaid", "declined", "withdrawn"].includes(status)) return {};
  try {
    await asUser(user.id, (tx) => tx.execute(sql`select decide_leave(${id}, ${status})`));
  } catch (error) {
    if (databaseError(error)?.code === "42501") return { error: "You do not have the right to do this." };
    return { error: explain(error) };
  }
  refresh(slug);
  return {};
}
