"use client";

import { useContext, useId, useState } from "react";
import { shrinkPhoto } from "@/lib/shrink-photo";
import { StateContext } from "./action-form";
import { QuestionPicture } from "./question-picture";
import { RowButton } from "./ui";

/** One picture for a question. It is uploaded at once, and belongs to the question when the form is saved. */
export function PictureField({ slug, saved }: { slug: string; saved: string | null }) {
  const id = useId();
  const state = useContext(StateContext);
  const [seen, setSeen] = useState(state);
  const [picture, setPicture] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // After an answer from the server the form starts again from what it returned.
  if (seen !== state) {
    setSeen(state);
    if (state.values) setPicture(state.values.pictureId || null);
  }

  async function send(file: File) {
    setBusy(true);
    setProblem(null);
    try {
      const body = await shrinkPhoto(file, 1400).catch(() => null);
      if (!body) return setProblem("This picture cannot be opened here. Try a PNG or JPEG.");
      const response = await fetch(`/i/${slug}/questions/pictures`, { method: "POST", body, headers: { "Content-Type": "image/jpeg" } });
      const answer = await response.json().catch(() => null);
      if (response.ok && answer?.id) setPicture(answer.id);
      else setProblem(answer?.error ?? "The picture could not be saved. Try again.");
    } catch {
      setProblem("The picture could not be saved. Check your internet connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{picture ? "Change the picture" : "Picture, if the question needs one"}</label>
      <input
        id={id} type="file" accept="image/*" disabled={busy}
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void send(file); }}
        className="block min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-solid file:border-stone-300 file:bg-white file:px-4 file:text-sm file:font-medium"
      />
      <input type="hidden" name="pictureId" value={picture ?? ""} />
      <p role="status" className="text-sm">{busy ? "Saving the picture…" : ""}</p>
      {problem && <p role="alert" className="mt-1.5 text-sm text-red-700">{problem}</p>}
      {picture && (
        <>
          <QuestionPicture slug={slug} id={picture} />
          <RowButton type="button" onClick={() => setPicture(null)}>Remove the picture</RowButton>
        </>
      )}
    </div>
  );
}
