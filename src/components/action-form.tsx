"use client";

import { createContext, useActionState, useContext, type ComponentProps, type ReactNode } from "react";
import type { FormState } from "@/lib/forms";
import { weekdays } from "@/lib/roles";
import { Button, Field, Notice, RowButton, SelectField, TextAreaField } from "./ui";

export const StateContext = createContext<FormState>({});

/** A form that sends to a server action and shows its errors beside the right fields. */
export function ActionForm({
  action,
  submit,
  variant,
  children,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submit: string;
  /** "secondary" for a form that is not the main one on its page. */
  variant?: "primary" | "secondary";
  children?: ReactNode;
}) {
  const [state, send, pending] = useActionState(action, {});
  return (
    <form action={send} className="space-y-4">
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && (
        <Notice tone="success">
          <p>{state.success}</p>
          {state.link && <p className="mt-2 font-mono text-xs break-all select-all">{state.link}</p>}
        </Notice>
      )}
      <StateContext value={state}>{children}</StateContext>
      <Button variant={variant} disabled={pending}>{pending ? "Please wait…" : submit}</Button>
    </form>
  );
}

/** A small text button inside a list row that can say why it did not work. */
export function RowForm({ action, submit, label }: { action: () => Promise<FormState>; submit: string; label: string }) {
  const [state, send, pending] = useActionState(action, {});
  return (
    <form action={send}>
      <RowButton disabled={pending} aria-label={label}>{submit}</RowButton>
      {state.error && <p role="alert" className="max-w-sm text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export function FormField({ defaultValue, ...props }: ComponentProps<typeof Field>) {
  const { fields, values } = useContext(StateContext);
  return <Field {...props} defaultValue={values?.[props.name] ?? defaultValue} error={fields?.[props.name]} />;
}

export function FormSelect({ defaultValue, ...props }: ComponentProps<typeof SelectField>) {
  const { fields, values } = useContext(StateContext);
  const value = values?.[props.name] ?? defaultValue;
  // The key makes React apply the kept value after the browser resets the form.
  return <SelectField key={String(value)} {...props} defaultValue={value} error={fields?.[props.name]} />;
}

export function FieldError({ name }: { name: string }) {
  const { fields } = useContext(StateContext);
  return fields?.[name] ? <p className="mt-1.5 text-sm text-red-700">{fields[name]}</p> : null;
}

export function FormTextArea({ defaultValue, ...props }: ComponentProps<typeof TextAreaField>) {
  const { fields, values } = useContext(StateContext);
  return <TextAreaField {...props} defaultValue={values?.[props.name] ?? defaultValue} error={fields?.[props.name]} />;
}

export function FormCheckbox({ label, name, defaultChecked = false }: { label: string; name: string; defaultChecked?: boolean }) {
  const { values } = useContext(StateContext);
  // An empty box is not sent at all, so any kept values mean that a missing name was not ticked.
  const checked = values ? values[name] === "on" : defaultChecked;
  return (
    <label className="flex min-h-11 items-center gap-2 py-1.5">
      <input key={String(checked)} type="checkbox" name={name} defaultChecked={checked} className="size-5 shrink-0 accent-teal-700" />
      {label}
    </label>
  );
}

/** Day checkboxes. A rejected form returns the ticked days as one comma-separated value. */
export function FormWeekdays({ legend, name, defaultValue }: { legend: string; name: string; defaultValue: number[] }) {
  const { values } = useContext(StateContext);
  const kept = values?.[name];
  const chosen = kept === undefined ? defaultValue : kept.split(",").map(Number);
  return (
    <fieldset key={String(chosen)}>
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5">
        {weekdays.map((label, index) => (
          <label key={label} className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              name={name}
              value={index + 1}
              defaultChecked={chosen.includes(index + 1)}
              className="size-5 accent-teal-700"
            />
            {label}
          </label>
        ))}
      </div>
      <FieldError name={name} />
    </fieldset>
  );
}
