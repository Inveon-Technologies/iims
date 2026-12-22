import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

type Mail = { to: string; subject: string; lines: string[]; action: { label: string; url: string } };

let transport: Transporter | undefined;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export async function sendMail({ to, subject, lines, action }: Mail) {
  const { SMTP_URL, MAIL_FROM, MAIL_DIR } = env();
  // Names typed by users end up in subjects, so keep them on one line.
  const safeSubject = subject.replace(/\s+/g, " ").slice(0, 200);
  const text = `${lines.join("\n\n")}\n\n${action.label}: ${action.url}\n`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1c1917;max-width:480px">
${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n")}
<p><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(action.label)}</a></p>
<p style="font-size:13px;color:#57534e">If the button does not work, open this address:<br>${escapeHtml(action.url)}</p></div>`;

  if (!SMTP_URL) {
    const folder = path.resolve(/* turbopackIgnore: true */ process.cwd(), MAIL_DIR ?? ".mail");
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, `${Date.now()}-${randomUUID().slice(0, 8)}.json`);
    await writeFile(file, JSON.stringify({ to, subject: safeSubject, text, url: action.url }, null, 2));
    return;
  }
  transport ??= nodemailer.createTransport(SMTP_URL);
  await transport.sendMail({ from: MAIL_FROM, to, subject: safeSubject, text, html });
}
