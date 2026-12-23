"use client";

import { useActionState, useState } from "react";
import type { Choice } from "@/lib/choices";
import { MAX_ROWS, type ImportState } from "@/lib/imports";
import { toCsv } from "@/lib/csv";
import { Badge, Button, ButtonLink, Card, Field, Notice, SelectField, TextAreaField } from "./ui";

/** Excel on Windows often saves CSV files in an older alphabet. */
function decode(bytes: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Adds many people at once from cells of a spreadsheet, after showing what each row would do. */
export function ListImport({ action, branches, one, many, headings, example, needed, done }: {
  action: (state: ImportState, form: FormData) => Promise<ImportState>;
  branches: Choice[];
  /** What a row is, such as "student" and "students". */
  one: string; many: string;
  headings: string[];
  /** One made-up row under the headings. */
  example: string[];
  /** The columns that cannot be left out, in words. */
  needed: string;
  done: { href: string; label: string; text: string };
}) {
  const counted = (count: number) => (count === 1 ? `1 ${one}` : `${count} ${many}`);
  const [state, send, pending] = useActionState(action, {});
  const [text, setText] = useState("");
  const [branchId, setBranchId] = useState(branches[0].id);
  const [checked, setChecked] = useState("");
  const [fileError, setFileError] = useState<string>();
  const sample = [headings, example];
  // The result on the screen belongs to one text and branch. After a change, it has to be checked again.
  const current = `${branchId} ${text}`;
  const rows = checked === current ? state.rows : undefined;
  const bad = rows?.filter((row) => row.problems.length > 0) ?? [];
  const fresh = rows?.filter((row) => !row.exists && row.problems.length === 0) ?? [];

  if (state.added !== undefined) {
    return (
      <Card>
        <Notice tone="success">
          {state.added === 0 ? "Nobody new was in the list." : `${counted(state.added)} added.`}
          {state.skipped ? ` ${counted(state.skipped)} skipped, because they were already here.` : ""}
        </Notice>
        <p className="mt-4 mb-4 text-stone-700">{done.text}</p>
        <ButtonLink href={done.href}>{done.label}</ButtonLink>
      </Card>
    );
  }

  async function readFile(file: File | undefined) {
    setFileError(undefined);
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      setFileError("Save this file as CSV first, or copy its cells and paste them below.");
    } else if (file.size > 900_000) setFileError("This file is too large. Import it in smaller parts.");
    else setText(decode(await file.arrayBuffer()));
  }

  return (
    <form action={send} onSubmit={() => setChecked(current)} className="space-y-6">
      <Card>
        <ol className="mb-5 list-decimal space-y-1 pl-5 text-stone-700">
          <li>
            Download the{" "}
            <a
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(toCsv(sample))}`}
              download={`${many}.csv`}
              className="font-medium text-teal-800 underline"
            >
              example file
            </a>{" "}
            and open it in Excel or Google Sheets.
          </li>
          <li>Fill in up to {MAX_ROWS} {many}. {needed}</li>
          <li>Copy all the cells with their headings and paste them below, or choose the file saved as CSV.</li>
        </ol>
        <div className="space-y-4">
          {state.error && checked === current && <Notice tone="error">{state.error}</Notice>}
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Branch" name="branchId" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </SelectField>
            <Field
              label="CSV file"
              name="file"
              type="file"
              accept=".csv,.txt,.tsv,.xlsx,.xls"
              error={fileError}
              onChange={(event) => {
                void readFile(event.target.files?.[0]);
                // The text below is what is sent, so the file itself is not needed.
                event.target.value = "";
              }}
            />
          </div>
          <TextAreaField
            label={`${many[0].toUpperCase()}${many.slice(1)}`}
            name="rows"
            rows={8}
            spellCheck={false}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={headings.join("  ")}
          />
          <Button name="intent" value="check" variant={rows ? "secondary" : "primary"} disabled={pending || !text.trim()}>
            {pending ? "Please wait…" : "Check the list"}
          </Button>
        </div>
      </Card>
      {rows && (
        <Card>
          <h2 className="mb-3 text-lg font-bold">Check before you add them</h2>
          {bad.length > 0 ? (
            <Notice tone="error">
              {bad.length === 1 ? "1 row needs" : `${bad.length} rows need`} a correction. Nothing has been added.
            </Notice>
          ) : (
            <div className="space-y-4">
              <p>
                {counted(fresh.length)} will be added.
                {rows.length > fresh.length && ` ${counted(rows.length - fresh.length)} will be skipped, because they are already here.`}
              </p>
              {fresh.length > 0 && (
                <Button name="intent" value="save" disabled={pending}>
                  {pending ? "Please wait…" : `Add ${counted(fresh.length)}`}
                </Button>
              )}
            </div>
          )}
          <ul className="mt-4 divide-y divide-stone-200">
            {[...bad, ...rows.filter((row) => row.problems.length === 0)].slice(0, 100).map((row) => (
              <li key={row.line} className="py-3">
                <p>
                  <span className="mr-2 text-sm text-stone-600 tabular-nums">Row {row.line}</span>
                  <span className="font-medium">{row.name || "No name"}</span> {row.exists && <Badge muted>Already here</Badge>}
                </p>
                <p className="text-sm break-words text-stone-600">
                  {row.details}
                </p>
                {row.problems.map((problem) => (
                  <p key={problem} className="text-sm break-words text-red-700">{problem}</p>
                ))}
              </li>
            ))}
          </ul>
          {rows.length > 100 && <p className="mt-3 text-sm text-stone-600">The first 100 of {rows.length} rows are shown.</p>}
        </Card>
      )}
    </form>
  );
}
