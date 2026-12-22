"use client";

import { createContext, useActionState, useContext, type ComponentProps, type ReactNode } from "react";
import type { FormState } from "@/lib/forms";
import { Button, Field, Notice, SelectField } from "./ui";

const StateContext = createContext<FormState>({});

/** A form that sends to a server action and shows its errors beside the right fields. */
export function ActionForm({
  action,
  submit,
  children,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submit: string;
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
      <Button disabled={pending}>{pending ? "Please wait…" : submit}</Button>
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
