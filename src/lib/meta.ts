import { createHmac, timingSafeEqual } from "node:crypto";
import { SendProblem } from "./whatsapp";

/** What receive_leads in the database takes. */
export type LeadEvent =
  | { channel: "page"; account: string; id: string }
  | { channel: "whatsapp"; account: string; id: string; name: string | null; phone: string | null; text: string; message: string };

export type Lead = {
  name: string | null; phone: string | null; email: string | null; message: string | null; source: "facebook" | "instagram";
};

const same = (one: string, other: string) => {
  const [a, b] = [Buffer.from(one), Buffer.from(other)];
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Meta signs every call with the app secret, so nobody else can send in leads. */
export const isSigned = (body: Buffer, header: string | null, appSecret: string) =>
  same(`sha256=${createHmac("sha256", appSecret).update(body).digest("hex")}`, header ?? "");

export const isSameWord = same;

type Hook = { object?: string; entry?: { id?: string; changes?: { field?: string; value?: Record<string, unknown> }[] }[] };
type Contact = { wa_id?: string; user_id?: string; profile?: { name?: string; username?: string } };
type Message = {
  id?: string; from?: string; from_user_id?: string; type?: string; text?: { body?: string }; button?: { text?: string };
  referral?: { headline?: string };
};

const kinds: Record<string, string> = {
  image: "a photo", video: "a video", audio: "a voice message", document: "a document", location: "a place", contacts: "a contact", sticker: "a sticker",
};

/** Reads the filled-in forms and first messages out of what Meta sends, and leaves everything else out. */
export function readEvents(hook: Hook): LeadEvent[] {
  const changes = (hook.entry ?? []).flatMap((entry) => (entry.changes ?? []).map((change) => ({ entry, field: change.field, value: change.value ?? {} })));
  if (hook.object === "page") {
    return changes.flatMap(({ entry, field, value }) =>
      field === "leadgen" && value.leadgen_id
        ? [{ channel: "page" as const, account: String(value.page_id ?? entry.id), id: String(value.leadgen_id) }]
        : [],
    );
  }
  if (hook.object !== "whatsapp_business_account") return [];
  return changes.flatMap(({ field, value }) => {
    if (field !== "messages") return [];
    const { metadata, contacts = [], messages = [] } = value as { metadata?: { phone_number_id?: string }; contacts?: Contact[]; messages?: Message[] };
    return messages.flatMap((message) => {
      const { id, from, from_user_id: userId, type = "", referral } = message;
      if (!id || !metadata?.phone_number_id || type === "reaction" || type === "system") return [];
      const contact = contacts.find((item) => (from ? item.wa_id === from : item.user_id === userId));
      const text = message.text?.body ?? message.button?.text ?? "";
      const words = text || `Sent ${kinds[type] ?? "a message"}.`;
      return [{
        channel: "whatsapp" as const, account: metadata.phone_number_id, id, text,
        name: contact?.profile?.name ?? contact?.profile?.username ?? null,
        // Someone with a WhatsApp username can keep their number hidden.
        phone: from && /^\d{7,15}$/.test(from) ? `+${from}` : null,
        message: referral?.headline ? `${words}\n\nFrom the ad: ${referral.headline}` : words,
      }];
    });
  });
}

type Field = { name?: string; values?: unknown[] };

/** Turns the answers of a lead form into an enquiry. Answers to the institute's own questions go into the message. */
export function readLead({ field_data = [], platform }: { field_data?: Field[]; platform?: string }): Lead {
  const answers = new Map(field_data.map((field) => [String(field.name), (field.values ?? []).join(", ").trim()]));
  const take = (...names: (string | undefined)[]) => {
    const name = names.find((item) => item && answers.get(item));
    const value = name ? answers.get(name)! : null;
    if (name) answers.delete(name);
    return value;
  };
  const first = take("first_name");
  const last = take("last_name");
  const name = take("full_name", "name") ?? ([first, last].filter(Boolean).join(" ") || null);
  const phone = take("phone_number", "phone", "work_phone_number", [...answers.keys()].find((key) => /phone|mobile|whatsapp/i.test(key)));
  const email = take("email", "work_email");
  const rest = [...answers].filter(([, value]) => value).map(([key, value]) => {
    const label = key.replace(/_/g, " ");
    return `${label.charAt(0).toUpperCase()}${label.slice(1)}: ${value}`;
  });
  return { name, phone, email, message: rest.join("\n") || null, source: platform === "ig" ? "instagram" : "facebook" };
}

/** Meta's own button for testing a form sends made-up answers. */
export const isTestLead = (lead: Lead) => [lead.name, lead.phone, lead.email].some((value) => value?.startsWith("<test lead"));

type Account = { apiUrl: string; token: string };

async function call({ apiUrl, token }: Account, path: string, method = "GET"): Promise<Record<string, unknown>> {
  const response = await fetch(`${apiUrl}/${path}`, {
    method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new SendProblem("Meta could not be reached.", true);
  });
  const answer = await response.json().catch(() => null);
  if (response.ok && answer) return answer;
  const code = Number(answer?.error?.code ?? NaN);
  if (code === 190) throw new SendProblem("Meta does not accept the access token. The owner must connect again with a new one.");
  if (code === 3 || code === 10 || (code >= 200 && code <= 299)) {
    throw new SendProblem("The access token does not have the permissions listed in the settings.");
  }
  if (code === 100) throw new NotThere("Meta could not find this. Check the ID, and that the access token belongs to it.");
  throw new SendProblem(
    `Meta refused this (${Number.isNaN(code) ? response.status : code}).`,
    response.status >= 500 || response.status === 429 || [1, 2, 4, 17, 32, 613].includes(code),
  );
}

class NotThere extends SendProblem {}

/** The answers someone gave in a lead form. */
export async function fetchLead(account: Account, leadId: string): Promise<Lead> {
  const path = `${encodeURIComponent(leadId)}?fields=field_data`;
  try {
    return readLead(await call(account, `${path},platform`));
  } catch (error) {
    if (!(error instanceof NotThere)) throw error;
    // The same answer comes back when Meta does not know the field "platform" for this lead.
    return readLead(await call(account, path));
  }
}

/** Checks the token, and asks Meta to tell us about new leads of the page. Returns the page's own token. */
export async function connectPage(account: Account, pageId: string): Promise<{ name: string; token: string }> {
  const page = await call(account, `${pageId}?fields=name,access_token`);
  const token = typeof page.access_token === "string" ? page.access_token : account.token;
  await call({ ...account, token }, `${pageId}/subscribed_apps?subscribed_fields=leadgen`, "POST");
  return { name: String(page.name ?? "Facebook page"), token };
}

/** Asks Meta to send the messages of a WhatsApp Business account to the institute's app. */
export async function connectNumber(account: Account, phoneId: string, accountId: string) {
  await call(account, `${phoneId}?fields=id`);
  await call(account, `${accountId}/subscribed_apps`, "POST");
}
