"use client";

import { useActionState, useState } from "react";
import type { ImportState } from "@/app/i/[slug]/admissions/import/actions";
import type { Choice } from "@/lib/choices";
import { formatDay } from "@/lib/dates";
import { headings, MAX_ROWS } from "@/lib/student-import";
import { toCsv } from "@/lib/csv";
import { Badge, Button, ButtonLink, Card, Field, Notice, SelectField, TextAreaField } from "./ui";

const students = (count: number) => (count === 1 ? "1 student" : `${count} students`);

/** Excel on Windows often saves CSV files in an older alphabet. */
function decode(bytes: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function StudentImport({
  slug, action, branches, courses,
}: {
  slug: string;
  action: (state: ImportState, form: FormData) => Promise<ImportState>;
  branches: Choice[];
  courses: string[];
}) {
  const [state, send, pending] = useActionState(action, {});
  const [text, setText] = useState("");
  const [branchId, setBranchId] = useState(branches[0].id);
  const [checked, setChecked] = useState("");
  const [fileError, setFileError] = useState<string>();
  const sample = [headings, ["Asha Patil", "9876543210", "asha@example.com", "Ravi Patil", "9876500000", courses[0], "", "04/01/2027", "12000", "01/02/2027", "", "Yes"]];
  // The result on the screen belongs to one text and branch. After a change, it has to be checked again.
  const current = `${branchId} ${text}`;
  const rows = checked === current ? state.rows : undefined;
  const bad = rows?.filter((row) => row.problems.length > 0) ?? [];
  const fresh = rows?.filter((row) => !row.exists && row.problems.length === 0) ?? [];

  if (state.added !== undefined) {
    return (
      <Card>
        <Notice tone="success">
          {state.added === 0 ? "Nobody new was in the list." : `${students(state.added)} added.`}
          {state.skipped ? ` ${students(state.skipped)} skipped, because they were already here.` : ""}
        </Notice>
        <p className="mt-4 mb-4 text-stone-700">On the Admissions page you can email everyone an invitation to sign in.</p>
        <ButtonLink href={`/i/${slug}/admissions`}>Open admissions</ButtonLink>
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
              download="students.csv"
              className="font-medium text-teal-800 underline"
            >
              example file
            </a>{" "}
            and open it in Excel or Google Sheets.
          </li>
          <li>Fill in up to {MAX_ROWS} students. Name, phone, course and admission date are needed.</li>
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
            label="Students"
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
                {students(fresh.length)} will be added.
                {rows.length > fresh.length && ` ${students(rows.length - fresh.length)} will be skipped, because they are already here.`}
              </p>
              {fresh.length > 0 && (
                <Button name="intent" value="save" disabled={pending}>
                  {pending ? "Please wait…" : `Add ${students(fresh.length)}`}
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
                  {[row.phone, row.course, row.batch, row.admittedOn && `admitted on ${formatDay(row.admittedOn)}`].filter(Boolean).join(", ")}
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
