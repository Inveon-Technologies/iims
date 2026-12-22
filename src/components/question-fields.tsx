"use client";

import { useState } from "react";
import type { QuestionKind } from "@/db/schema";
import type { Places } from "@/lib/quizzes";
import { FormCheckbox, FormField, FormSelect, FormTextArea } from "./action-form";

type Values = {
  kind: QuestionKind; subjectId?: string; topicId?: string | null; body?: string; explanation?: string | null;
  options?: string[]; correct?: number[]; answer?: number | null; tolerance?: number;
};

export function QuestionFields({ values, places, labels }: { values: Values; places: Places; labels: Record<QuestionKind, string> }) {
  const [kind, setKind] = useState(values.kind);
  const options = values.options ?? [];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormSelect
          label="Subject or topic" name="place" required
          defaultValue={values.subjectId ? [values.subjectId, values.topicId].filter(Boolean).join("/") : places[0]?.id}
        >
          {places.map((subject) => (
            <optgroup key={subject.id} label={subject.name}>
              <option value={subject.id}>{subject.name}, whole subject</option>
              {subject.topics.map((topic) => (
                <option key={topic.id} value={`${subject.id}/${topic.id}`}>{topic.name}</option>
              ))}
            </optgroup>
          ))}
        </FormSelect>
        <FormSelect label="Kind of answer" name="kind" defaultValue={values.kind} onChange={(event) => setKind(event.target.value as QuestionKind)}>
          {(Object.keys(labels) as QuestionKind[]).map((key) => (
            <option key={key} value={key}>{labels[key]}</option>
          ))}
        </FormSelect>
      </div>
      <FormTextArea label="Question" name="body" required maxLength={2000} defaultValue={values.body} />
      {(kind === "one" || kind === "many") && (
        <fieldset className="space-y-3">
          <legend className="mb-1.5 text-sm font-medium">Options. Tick what is right, and leave the rest of the lines empty.</legend>
          {Array.from({ length: Math.max(6, options.length) }, (_, index) => index + 1).map((place) => (
            <div key={place} className="grid grid-cols-[1fr_auto] items-end gap-3">
              <FormField label={`Option ${place}`} name={`option${place}`} maxLength={500} defaultValue={options[place - 1]} />
              <FormCheckbox label={`Right ${place}`} name={`right${place}`} defaultChecked={values.correct?.includes(place)} />
            </div>
          ))}
        </fieldset>
      )}
      {kind === "number" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Right answer" name="answer" inputMode="text" required defaultValue={values.answer ?? ""} />
          <FormField
            label="Allowed difference" name="tolerance" inputMode="decimal" defaultValue={values.tolerance || ""}
            hint="With 0.1, an answer from 9.7 to 9.9 is right when the answer is 9.8."
          />
        </div>
      )}
      <FormTextArea
        label="Explanation" name="explanation" rows={2} maxLength={2000} defaultValue={values.explanation ?? ""}
        hint="Students see this with their results."
      />
    </>
  );
}
