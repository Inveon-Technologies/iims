import "server-only";
import { sql } from "drizzle-orm";
import { asVisitor } from "@/db";
import type { MessageChannel, MessageKind } from "@/db/schema";
import { checkWork } from "./ai-checks";
import { draftQuestions } from "./ai-questions";
import { env } from "./env";
import { checkLeads } from "./leads";
import { logError } from "./log-error";
import { sendMail } from "./mail";
import { emailFor, pushFor, whatsappFor } from "./message-text";
import { checkOpenPayments, sendRefunds } from "./online-payments";
import { sendPush } from "./push";
import { unseal } from "./seal";
import { SendProblem, sendWhatsapp, whatsappNumber } from "./whatsapp";

const AT_ONCE = 5;
const MAX_ATTEMPTS = 5;

type Waiting = {
  id: string; kind: MessageKind; channel: MessageChannel; recipient: string; name: string;
  details: Record<string, unknown>; attempts: number; institute: string; slug: string; reply_to: string | null;
  phone_id: string | null; language: string | null; sealed: string | null;
};

async function deliver(message: Waiting): Promise<string | null> {
  const { APP_URL, AUTH_SECRET, WHATSAPP_API_URL } = env();
  if (message.channel === "email") {
    if (message.kind === "invitation") {
      // The secret in the link is kept encrypted while the message waits.
      message.details.token = unseal(AUTH_SECRET, String(message.details.sealed));
      if (!message.details.token) throw new SendProblem("This invitation can no longer be read. Invite the student again.");
    }
    try {
      await sendMail({
        ...emailFor(message, APP_URL), to: message.recipient, fromName: message.institute, replyTo: message.reply_to,
      });
    } catch (error) {
      const code = (error as { responseCode?: number }).responseCode ?? 0;
      logError("Reminder email failed", (error as { code?: string }).code ?? "unknown");
      throw code >= 500
        ? new SendProblem("The email was refused. Check the address.")
        : new SendProblem("The email service could not be reached.", true);
    }
    return null;
  }
  if (message.channel === "push") {
    const { rows } = await asVisitor((tx) => tx.execute<{ token: string }>(sql`select token from message_devices(${message.id})`));
    const { gone, providerId } = await sendPush(rows.map(({ token }) => token), pushFor(message));
    for (const token of gone) await asVisitor((tx) => tx.execute(sql`select drop_push_device(${message.id}, ${token})`));
    return providerId;
  }
  if (!message.phone_id || !message.sealed) throw new SendProblem("WhatsApp is not connected.");
  const token = unseal(AUTH_SECRET, message.sealed);
  if (!token) throw new SendProblem("The saved access token cannot be read. The owner must save it again.");
  const to = whatsappNumber(message.recipient);
  if (!to) throw new SendProblem("This is not a full phone number.");
  return sendWhatsapp({
    apiUrl: WHATSAPP_API_URL, token, phoneId: message.phone_id, language: message.language ?? "en", to, ...whatsappFor(message, APP_URL),
  });
}

async function send(message: Waiting) {
  let providerId: string | null = null;
  let problem: string | null = null;
  let retryAt: Date | null = null;
  try {
    providerId = await deliver(message);
  } catch (error) {
    const known = error instanceof SendProblem;
    if (!known) logError("Reminder failed", error);
    problem = known ? error.message : "Something went wrong while sending.";
    // Waits 5, 10, 20 and 40 minutes between tries.
    if (known && error.temporary && message.attempts < MAX_ATTEMPTS) {
      retryAt = new Date(Date.now() + 5 * 60_000 * 2 ** (message.attempts - 1));
    }
  }
  await asVisitor((tx) =>
    tx.execute(sql`select finish_message(${message.id}, ${providerId}, ${problem}, ${retryAt?.toISOString() ?? null})`),
  );
}

/** Writes down what is due, then sends everything that is waiting. */
async function runReminders() {
  await asVisitor((tx) => tx.execute(sql`select queue_messages(), queue_subscription_notices(), clear_old_selfies(), clear_unused_pictures(), clear_old_punches()`));
  for (;;) {
    const { rows } = await asVisitor((tx) => tx.execute<Waiting>(sql`select * from claim_messages(${AT_ONCE})`));
    await Promise.all(rows.map(send));
    if (rows.length < AT_ONCE) return;
  }
}

const store = globalThis as typeof globalThis & { lmsReminders?: boolean };

const jobs: [failed: string, run: () => Promise<void>][] = [
  ["Reminders could not run", runReminders],
  ["Payments could not be checked", checkOpenPayments],
  ["Refunds could not be sent", sendRefunds],
  ["Leads could not be fetched", checkLeads],
  ["Work could not be checked", checkWork],
  ["Questions could not be drafted", draftQuestions],
];

/** Runs in every copy of the app. The database makes sure that each message goes to one of them. */
export function startReminders() {
  if (store.lmsReminders) return;
  store.lmsReminders = true;
  // Each job has its own clock, so that none waits for a slow one or stops with it.
  for (const [failed, run] of jobs) {
    const tick = async () => {
      await run().catch((error) => logError(failed, error));
      setTimeout(tick, env().REMINDER_SECONDS * 1000).unref();
    };
    void tick();
  }
}
