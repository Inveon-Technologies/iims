"use client";

import { useContext, useState } from "react";
import { FieldError, FormField, StateContext } from "./action-form";
import { Button } from "./ui";
import type { Criterion } from "@/db/schema";
import { MAX_CRITERIA } from "@/lib/file-limits";

/** Names and marks for the parts of a task. Lines left empty do not count. */
export function CriteriaFields({ criteria }: { criteria: Criterion[] }) {
  const [rows, setRows] = useState(Math.max(3, criteria.length));
  return (
    <details open={criteria.length > 0} className="rounded-xl border border-stone-200 p-4">
      <summary className="cursor-pointer font-medium">Marks by criteria</summary>
      <p className="my-3 text-sm text-stone-600">For example Method 5, Answer 3, Neat work 2. Students see them with the task and later with their marks. The highest marks are then added up from here.</p>
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="grid grid-cols-[1fr_6rem] gap-3">
            <FormField label={`Criterion ${index + 1}`} name={`criterion${index + 1}`} maxLength={200} defaultValue={criteria[index]?.name} />
            <FormField label={`Marks ${index + 1}`} name={`points${index + 1}`} inputMode="numeric" defaultValue={criteria[index]?.marks} />
          </div>
        ))}
      </div>
      <FieldError name="criteria" />
      {rows < MAX_CRITERIA && <div className="mt-3"><Button type="button" variant="secondary" onClick={() => setRows(rows + 1)}>Add a line</Button></div>}
    </details>
  );
}

/** Marks for each criterion, with the sum worked out while typing. */
export function ScoreFields({ criteria, scores }: { criteria: Criterion[]; scores: number[] | null }) {
  const { fields, values } = useContext(StateContext);
  const [typed, setTyped] = useState<Record<number, string>>({});
  const valueOf = (index: number) => typed[index] ?? values?.[`score${index + 1}`] ?? scores?.[index]?.toString() ?? "";
  const total = criteria.reduce((sum, _, index) => sum + (Number(valueOf(index)) || 0), 0);
  return (
    <div className="space-y-3">
      {criteria.map((criterion, index) => (
        <div key={index}>
          <label className="flex items-center justify-between gap-3">
            <span className="min-w-0 break-words">{criterion.name} <span className="text-sm whitespace-nowrap text-stone-600">out of {criterion.marks}</span></span>
            <input
              name={`score${index + 1}`} type="number" inputMode="decimal" step="any" min={0} max={criterion.marks} required value={valueOf(index)}
              onChange={(event) => setTyped({ ...typed, [index]: event.target.value })}
              className="min-h-11 w-24 shrink-0 rounded-lg border border-stone-400 bg-white px-2.5 text-right text-base tabular-nums"
            />
          </label>
          {fields?.[`score${index + 1}`] && <p className="mt-1 text-sm text-red-700">{fields[`score${index + 1}`]}</p>}
        </div>
      ))}
      <p className="flex justify-between border-t border-stone-200 pt-3 font-bold">
        Together <span className="tabular-nums">{Math.round(total * 100) / 100} of {criteria.reduce((sum, { marks }) => sum + marks, 0)}</span>
      </p>
    </div>
  );
}

/** The criteria as students and teachers read them, with the marks once there are some. */
export function Criteria({ criteria, scores }: { criteria: Criterion[]; scores?: number[] | null }) {
  if (criteria.length === 0) return null;
  return (
    <ul className="divide-y divide-stone-200 text-sm">
      {criteria.map((criterion, index) => (
        <li key={index} className="flex justify-between gap-4 py-2">
          <span className="min-w-0 break-words">{criterion.name}</span>
          <span className="shrink-0 tabular-nums">{scores ? `${scores[index]} of ${criterion.marks}` : criterion.marks === 1 ? "1 mark" : `${criterion.marks} marks`}</span>
        </li>
      ))}
    </ul>
  );
}
