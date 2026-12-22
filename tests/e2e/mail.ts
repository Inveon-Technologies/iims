import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const MAIL_DIR = path.resolve("test-results-mail");

/** Waits for an email to a person and returns the link inside it. */
export async function mailLink(to: string, subject: RegExp): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const files = (await readdir(MAIL_DIR).catch(() => [])).sort().reverse();
    for (const file of files.filter((name) => name.endsWith(".json"))) {
      const mail = JSON.parse(await readFile(path.join(MAIL_DIR, file), "utf8").catch(() => "{}") || "{}");
      if (mail.to === to && subject.test(mail.subject)) return mail.url;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No email to ${to} matching ${subject}`);
}
