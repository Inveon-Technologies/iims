/** A failure in words that the institute's staff can act on. */
export class SendProblem extends Error {
  constructor(message: string, readonly temporary = false) {
    super(message);
  }
}

/** The full number WhatsApp needs. A number without a country code is taken as Indian. */
export function whatsappNumber(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10 && !phone.trim().startsWith("+")) return `91${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

const has = (...codes: number[]) => (code: number) => codes.includes(code);
// Meanings from Meta's list of WhatsApp error codes.
const problems: [matches: (code: number) => boolean, message: string, temporary?: boolean][] = [
  [has(0, 190), "WhatsApp no longer accepts the saved access token. The owner must save a new one."],
  [(code) => has(3, 10, 131005)(code) || (code >= 200 && code <= 299), "The access token may not send messages from this number."],
  [has(1, 2, 4, 80007, 130429, 131000, 131016, 131056, 134101), "WhatsApp is busy.", true],
  [has(131026), "This number cannot receive WhatsApp messages."],
  [has(130403), "This person has blocked the institute on WhatsApp."],
  [has(131042, 134011), "Payment for WhatsApp messages is not set up with Meta."],
  [has(131048, 131064), "WhatsApp has limited this number, often because people reported its messages."],
  [has(132001), "WhatsApp has not approved this text in the chosen language, or its name is different."],
  [has(132000, 132012), "The text registered with WhatsApp has different gaps from the one shown in the settings."],
  [has(132007, 132015, 132016), "WhatsApp has stopped this text. Check it in WhatsApp Manager."],
];

type Message = {
  apiUrl: string; token: string; phoneId: string; to: string; template: string; language: string; words: Record<string, string>;
};

/** Sends one approved text and returns WhatsApp's id for it. */
export async function sendWhatsapp({ apiUrl, token, phoneId, to, template, language, words }: Message): Promise<string | null> {
  const response = await fetch(`${apiUrl}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: {
        name: template,
        language: { code: language },
        components: [
          {
            type: "body",
            // WhatsApp refuses line breaks and long gaps inside these words.
            parameters: Object.entries(words).map(([name, text]) => ({
              type: "text", parameter_name: name, text: text.replace(/\s+/g, " "),
            })),
          },
        ],
      },
    }),
  }).catch(() => {
    throw new SendProblem("WhatsApp could not be reached.", true);
  });
  const answer = await response.json().catch(() => null);
  if (response.ok) return answer?.messages?.[0]?.id ?? null;
  const code = Number(answer?.error?.code ?? NaN);
  const known = problems.find(([matches]) => matches(code));
  if (known) throw new SendProblem(known[1], known[2]);
  throw new SendProblem(
    `WhatsApp refused the message (${Number.isNaN(code) ? response.status : code}).`,
    response.status >= 500 || response.status === 429,
  );
}
