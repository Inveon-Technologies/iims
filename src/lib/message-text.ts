import type { MessageKind } from "@/db/schema";
import { formatMoney } from "./money";
import { formatDay } from "./dates";
import { INVITATION_DAYS } from "./invitations";

/** The texts to register with WhatsApp. It only sends texts that it has approved, word for word. */
export const templates = {
  fee_due: {
    name: "iims_fee_due",
    text: "Fee reminder from {{institute}}: the fee of {{amount}} for {{student}} has the due date {{date}}. If you have already paid, please ignore this message.",
    sample: { institute: "Bright Academy", amount: "₹5,000", student: "Asha Patil", date: "4 Jan 2027" },
  },
  missed_class: {
    name: "iims_missed_class",
    text: "Message from {{institute}}: {{student}} was marked absent in the class {{batch}} on {{date}}. Please contact us if this is a mistake.",
    sample: { institute: "Bright Academy", student: "Asha Patil", batch: "Morning batch", date: "4 Jan 2027" },
  },
  offer: {
    name: "iims_offer",
    text: "Offer from {{institute}}: {{offer}}, until {{date}}. Reply to this message or call us to know more. To get no more offers, open {{link}} at any time.",
    sample: { institute: "Bright Academy", offer: "10% off for early admission", date: "4 Jan 2027", link: "https://example.com/stop/abc" },
  },
} as const;

type Waiting = { kind: MessageKind; name: string; institute: string; slug: string; details: Record<string, unknown> };

export function emailFor({ kind, name, institute, slug, details }: Waiting, appUrl: string) {
  const base = `${appUrl}/i/${slug}`;
  const button = (label: string, path: string) => (details.has_login ? { label, url: `${base}/${path}` } : undefined);
  switch (kind) {
    case "fee_due": {
      const amount = formatMoney(Number(details.amount));
      const date = formatDay(String(details.due_on));
      return {
        subject: details.overdue ? `Fees overdue since ${date}` : `Fees due on ${date}`,
        lines: [
          `The fee of ${amount} for ${name} at ${institute} ${details.overdue ? "was" : "is"} due on ${date}.`,
          "If you have already paid, please ignore this email.",
        ],
        action: button("See my fees", "fees"),
      };
    }
    case "missed_class": {
      const date = formatDay(String(details.held_on));
      return {
        subject: `Missed class on ${date}`,
        lines: [
          `${name} was marked absent in the class ${details.batch} on ${date}.`,
          `If this is a mistake, please contact ${institute}.`,
        ],
        action: button("See my attendance", "attendance"),
      };
    }
    case "call_list": {
      const calls = details.count === 1 ? "1 call" : `${details.count} calls`;
      return {
        subject: `${calls} to make today`,
        lines: [`${details.branch} has ${calls} to make today, including any that are late.`],
        action: { label: "See who to call", url: `${base}/enquiries` },
      };
    }
    case "invitation":
      return {
        subject: `${institute} has invited you`,
        lines: [
          `${details.sender} has invited you to join ${institute} (${details.branch}) as a student.`,
          `The invitation works for ${INVITATION_DAYS} days, and only for this email address.`,
        ],
        action: { label: "Accept invitation", url: `${appUrl}/invite/${details.token}` },
      };
    case "subscription": {
      const date = formatDay(String(details.until));
      const what = details.trial ? "free trial" : "subscription";
      return {
        subject: details.ended ? `Your ${what} has ended` : `Your ${what} ends on ${date}`,
        lines: [
          details.ended
            ? `The ${what} of ${institute} ended on ${date}. Your data is safe and daily work goes on, but you cannot add students.`
            : `The ${what} of ${institute} ends on ${date}. After that you cannot add students until you choose a plan.`,
        ],
        action: { label: "See the plans", url: `${base}/subscription` },
      };
    }
    case "offer":
      return {
        subject: `${details.offer} at ${institute}`,
        lines: [
          `Hello ${name},`,
          `${institute} has an offer for you: ${details.offer}.`,
          ...(details.text ? String(details.text).split("\n").filter((line) => line.trim()) : []),
          `The offer is open until ${formatDay(String(details.ends_on))}. Answer this email or call us to know more.`,
        ],
        stopUrl: `${appUrl}/stop/${details.stop}`,
      };
    case "receipt": {
      const tax = Number(details.tax ?? 0);
      const balance = Number(details.balance ?? 0);
      return {
        subject: `Receipt ${details.number} from ${institute}`,
        lines: [
          `${institute} has received ${formatMoney(Number(details.amount))} for ${name} on ${formatDay(String(details.on))}. The receipt number is ${details.number}.`,
          ...(tax > 0 ? [`This includes GST of ${formatMoney(tax)}. The GST number of the institute is ${details.gstin}.`] : []),
          balance > 0 ? `${formatMoney(balance)} is still to pay.` : "All fees are paid.",
        ],
        action: button("See the receipt", `fees/receipts/${details.payment}`),
      };
    }
    case "refund":
      return {
        subject: `Refund ${details.number} from ${institute}`,
        lines: [
          `${institute} has given back ${formatMoney(Number(details.amount))} for ${name}. The refund number is ${details.number}.`,
          "Money sent back online can take 5 to 7 working days to reach the account.",
        ],
        action: button("See my fees", "fees"),
      };
    case "notice":
      return {
        subject: String(details.title),
        lines: String(details.text).split("\n").filter((line) => line.trim()),
        action: button("Open", "notices"),
      };
    case "test":
      return {
        subject: `Test email from ${institute}`,
        lines: ["Email reminders work. Students will see this sender name and design."],
        action: { label: "Open the reminder settings", url: `${base}/messages/settings` },
      };
  }
}

/**
 * What shows on a locked phone, where anyone can read it. So it names no amounts and no other people,
 * and the page it opens has the rest.
 */
export function pushFor({ kind, institute, slug, details }: Waiting): { title: string; body: string; path: string } {
  const at = (path: string) => `/i/${slug}/${path}`;
  switch (kind) {
    case "fee_due": {
      const date = formatDay(String(details.due_on));
      return { title: institute, body: details.overdue ? `A fee was due on ${date}.` : `A fee is due on ${date}.`, path: at("fees") };
    }
    case "missed_class":
      return { title: institute, body: `You were marked absent on ${formatDay(String(details.held_on))}.`, path: at("attendance") };
    case "call_list":
      return { title: institute, body: details.count === 1 ? "1 call to make today" : `${details.count} calls to make today`, path: at("enquiries") };
    default:
      return { title: institute, body: "You have a new message.", path: `/i/${slug}` };
  }
}

/** The approved text to use, and the words that go into its gaps. */
export function whatsappFor({ kind, name, institute, details }: Waiting, appUrl: string): { template: string; words: Record<string, string> } {
  if (kind === "missed_class") {
    return {
      template: templates.missed_class.name,
      words: { institute, student: name, batch: String(details.batch), date: formatDay(String(details.held_on)) },
    };
  }
  if (kind === "fee_due") {
    return {
      template: templates.fee_due.name,
      words: {
        institute, amount: formatMoney(Number(details.amount)), student: name, date: formatDay(String(details.due_on)),
      },
    };
  }
  if (kind === "offer") {
    return {
      template: templates.offer.name,
      words: { institute, offer: String(details.offer), date: formatDay(String(details.ends_on)), link: `${appUrl}/stop/${details.stop}` },
    };
  }
  return { template: templates.fee_due.name, words: { ...templates.fee_due.sample, institute } };
}
