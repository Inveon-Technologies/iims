import "server-only";
import { z } from "zod";
import { env } from "./env";
import { SendProblem } from "./whatsapp";

const answerShape = z.object({
  data: z.array(
    z.object({ status: z.enum(["ok", "error"]), id: z.string().optional(), details: z.object({ error: z.string().optional() }).optional() }),
  ),
});

/** Sends one notification to all phones of a person, through Expo. Also says which phones no longer have the app. */
export async function sendPush(
  tokens: string[],
  { title, body, path }: { title: string; body: string; path: string },
): Promise<{ gone: string[]; providerId: string | null }> {
  if (tokens.length === 0) throw new SendProblem("This person no longer has the app.");
  const { EXPO_PUSH_URL, EXPO_ACCESS_TOKEN } = env();
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(EXPO_ACCESS_TOKEN && { Authorization: `Bearer ${EXPO_ACCESS_TOKEN}` }) },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify(tokens.map((to) => ({ to, title, body, data: { path }, sound: "default", channelId: "reminders" }))),
  }).catch(() => {
    throw new SendProblem("The notification service could not be reached.", true);
  });
  const answer = answerShape.safeParse(await response.json().catch(() => null));
  if (!response.ok || !answer.success) {
    throw new SendProblem("The notification service refused the message.", response.status >= 500 || response.status === 429);
  }
  const tickets = answer.data.data;
  const gone = tokens.filter((_, index) => tickets[index]?.details?.error === "DeviceNotRegistered");
  const sent = tickets.find((ticket) => ticket.status === "ok");
  if (!sent && gone.length < tokens.length) throw new SendProblem("The notification could not be delivered.");
  return { gone, providerId: sent?.id ?? null };
}
