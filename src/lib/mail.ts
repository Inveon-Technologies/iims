import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

type Mail = {
  to: string;
  subject: string;
  lines: string[];
  action?: { label: string; url: string };
  /** For messages that people can say no to: where they stop them. */
  stopUrl?: string;
  /** Shown as the sender's name, in front of the platform's own address. */
  fromName?: string;
  replyTo?: string | null;
};

let transport: Transporter | undefined;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export async function sendMail({ to, subject, lines, action, stopUrl, fromName, replyTo }: Mail) {
  const { SMTP_URL, MAIL_FROM, MAIL_DIR } = env();
  // Names typed by users end up in subjects, so keep them on one line.
  const safeSubject = subject.replace(/\s+/g, " ").slice(0, 200);
  const text = `${[...lines, ...(action ? [`${action.label}: ${action.url}`] : []), ...(stopUrl ? [`To get no more offers, open ${stopUrl}`] : [])].join("\n\n")}\n`;
  const button = action
    ? `
<p><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(action.label)}</a></p>
<p style="font-size:13px;color:#57534e">If the button does not work, open this address:<br>${escapeHtml(action.url)}</p>`
    : "";
  const stop = stopUrl
    ? `\n<p style="font-size:13px;color:#57534e"><a href="${escapeHtml(stopUrl)}" style="color:#57534e">Get no more offers</a></p>`
    : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1c1917;max-width:480px">
${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n")}${button}${stop}</div>`;

  if (!SMTP_URL) {
    const folder = path.resolve(/* turbopackIgnore: true */ process.cwd(), MAIL_DIR ?? ".mail");
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, `${Date.now()}-${randomUUID().slice(0, 8)}.json`);
    await writeFile(file, JSON.stringify({ to, subject: safeSubject, text, url: action?.url ?? stopUrl }, null, 2));
    return;
  }
  transport ??= nodemailer.createTransport(SMTP_URL);
  const from = fromName ? { name: fromName, address: MAIL_FROM.match(/<(.+)>/)?.[1] ?? MAIL_FROM } : MAIL_FROM;
  await transport.sendMail({
    from, replyTo: replyTo ?? undefined, to, subject: safeSubject, text, html,
    list: stopUrl ? { unsubscribe: { url: stopUrl, comment: "Get no more offers" } } : undefined,
  });
}
