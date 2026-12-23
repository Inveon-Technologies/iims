"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { MAX_LOGO_BYTES } from "@/lib/logo";
import { Button, Mark, Notice } from "./ui";

/** Redraws the picture as a PNG that fits in a square, so that it stays small and keeps clear edges. */
async function redraw(file: File): Promise<Blob> {
  const address = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = address;
    await picture.decode();
    for (const side of [512, 320, 160]) {
      const scale = Math.min(1, side / Math.max(picture.naturalWidth, picture.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
      canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (result && result.size <= MAX_LOGO_BYTES) return result;
    }
  } finally {
    URL.revokeObjectURL(address);
  }
  throw new Error("too large");
}

export function LogoUpload({ action, name, color, logo }: { action: string; name: string; color: string; logo: string | null }) {
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(file: File | null) {
    setBusy(true);
    setProblem(null);
    try {
      const body = file && (await redraw(file).catch(() => null));
      if (file && !body) return setProblem("This picture cannot be opened here. Try a PNG or JPEG.");
      const response = await fetch(action, { method: "POST", body, headers: { "Content-Type": "image/png" } });
      if (!response.ok) return setProblem((await response.json().catch(() => null))?.error ?? "The logo could not be saved. Try again.");
      router.refresh();
    } catch {
      setProblem("The logo could not be saved. Check your internet connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {problem && <Notice tone="error">{problem}</Notice>}
      <div className="flex flex-wrap items-center gap-5">
        <Mark name={name} color={color} logo={logo} className="size-20 border border-stone-200 text-3xl" />
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{logo ? "Change the logo" : "Add a logo"}</label>
          <input
            id={id} type="file" accept="image/*" disabled={busy}
            onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void send(file); }}
            className="block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-solid file:border-stone-300 file:bg-white file:px-4 file:text-sm file:font-medium"
          />
        </div>
        {logo && <Button type="button" variant="secondary" disabled={busy} onClick={() => send(null)}>Remove logo</Button>}
      </div>
      <p className="text-sm text-stone-600">Shown in the menu, on receipts and slips, and on your public pages.</p>
      <p role="status" className="sr-only">{busy ? "Saving the logo" : ""}</p>
    </div>
  );
}
