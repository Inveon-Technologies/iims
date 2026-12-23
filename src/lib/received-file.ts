import "server-only";
import type { FileKind } from "@/db/schema";
import { env } from "./env";
import { MAX_FILE_BYTES } from "./file-limits";

const kinds: Record<string, FileKind> = { "application/pdf": "pdf", "image/jpeg": "jpeg" };

export const refuseFile = (error: string, status = 400) => Response.json({ error }, { status });

/** Server actions check this themselves. A route has to do it on its own. */
export const isOwnSite = (request: Request) => request.headers.get("origin") === new URL(env().APP_URL).origin;

/** One photo or PDF from the body of a request, or the words that say what is wrong with it. */
export async function receiveFile(request: Request): Promise<{ name: string; kind: FileKind; content: Buffer } | string> {
  const kind = kinds[request.headers.get("content-type") ?? ""];
  if (!kind) return "Use photos or PDF files.";
  const length = Number(request.headers.get("content-length"));
  if (!(length > 0 && length <= MAX_FILE_BYTES)) return "Use files up to 5 MB.";
  const content = Buffer.from(await request.arrayBuffer());
  const isPdf = content.subarray(0, 5).toString("latin1") === "%PDF-";
  const isJpeg = content.length > 100 && content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (kind === "pdf" ? !isPdf || content.length < 100 : !isJpeg) return "This file is damaged or not what its name says.";
  const name = (new URL(request.url).searchParams.get("name") ?? "").replace(/\p{C}/gu, "").trim().slice(0, 200) || "File";
  return { name, kind, content };
}

/** Sends a private file back. A PDF is saved, never run inside this site. */
export function sendFile({ name, kind, content }: { name: string; kind: FileKind; content: Uint8Array<ArrayBuffer> }) {
  const isPdf = kind === "pdf";
  // The star form carries names in any language.
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
  return new Response(content, {
    headers: {
      "Content-Type": isPdf ? "application/pdf" : "image/jpeg",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `${isPdf ? "attachment" : "inline"}; filename*=UTF-8''${encoded}`,
    },
  });
}
