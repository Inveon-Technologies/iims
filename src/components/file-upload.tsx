"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { MAX_FILE_BYTES } from "@/lib/file-limits";
import { shrinkPhoto } from "@/lib/shrink-photo";
import { Notice } from "./ui";

const LONGEST_SIDE = 2000;

/** Sends chosen photos and PDFs one after another, and says which ones did not arrive. */
export function FileUpload({ action, label, hint = "Photos or PDF files up to 5 MB, 10 at most.", extra = {} }: {
  action: string; label: string; hint?: string;
  /** Sent along with the name of each file. */
  extra?: Record<string, string>;
}) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  async function send(file: File): Promise<string | undefined> {
    const isPdf = file.type === "application/pdf";
    let body: Blob = file;
    let name = file.name;
    if (!isPdf) {
      try {
        body = await shrinkPhoto(file, LONGEST_SIDE);
      } catch {
        return "This is not a photo or a PDF that can be opened here.";
      }
      name = `${name.replace(/\.[^.]*$/, "")}.jpg`;
    }
    if (body.size > MAX_FILE_BYTES) return "This file is larger than 5 MB.";
    try {
      const response = await fetch(`${action}?${new URLSearchParams({ ...extra, name })}`, {
        method: "POST",
        headers: { "Content-Type": isPdf ? "application/pdf" : "image/jpeg" },
        body,
      });
      if (response.status === 201) return;
      const answer = await response.json().catch(() => null);
      return answer?.error ?? "This file could not be sent. Open the page again and retry.";
    } catch {
      return "This file could not be sent. Check your internet connection and try again.";
    }
  }

  async function sendAll(files: File[]) {
    const failed: string[] = [];
    for (const [index, file] of files.entries()) {
      setProgress(`Sending ${index + 1} of ${files.length}…`);
      const problem = await send(file);
      if (problem) failed.push(`${file.name}: ${problem}`);
    }
    if (input.current) input.current.value = "";
    setProblems(failed);
    setProgress(null);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {problems.length > 0 && (
        <Notice tone="error">
          {problems.map((problem) => (
            <p key={problem} className="break-words">{problem}</p>
          ))}
        </Notice>
      )}
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
        <input
          ref={input}
          id={id}
          type="file"
          multiple
          accept="image/*,application/pdf"
          disabled={progress !== null}
          onChange={(event) => sendAll([...(event.target.files ?? [])])}
          aria-describedby={`${id}-hint`}
          className="block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-solid file:border-stone-300 file:bg-white file:px-4 file:text-sm file:font-medium"
        />
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-stone-600">{hint}</p>
      </div>
      <p role="status" className="text-sm">{progress}</p>
    </div>
  );
}
