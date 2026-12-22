import Link from "next/link";
import { useId, type ComponentProps, type ReactNode } from "react";

const buttonStyles = {
  primary: "bg-teal-700 text-white hover:bg-teal-800",
  secondary: "border border-stone-300 bg-white text-stone-800 hover:bg-stone-100",
};
const buttonBase =
  "inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60";

type Variant = { variant?: keyof typeof buttonStyles };

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & Variant) {
  return <button className={`${buttonBase} ${buttonStyles[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & Variant) {
  return <Link className={`${buttonBase} ${buttonStyles[variant]} ${className}`} {...props} />;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-stone-200 bg-white p-5 ${className}`}>{children}</section>;
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </div>
  );
}

export function Notice({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-red-300 bg-red-50 text-red-900",
    success: "border-teal-300 bg-teal-50 text-teal-900",
    info: "border-stone-300 bg-stone-100 text-stone-800",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-md border px-4 py-3 text-sm ${styles[tone]}`}>
      {children}
    </div>
  );
}

const badgeStyles = {
  normal: "bg-teal-100 text-teal-900",
  muted: "bg-stone-200 text-stone-700",
  alert: "bg-red-100 text-red-900",
};

export function Badge({
  children,
  muted = false,
  tone = muted ? "muted" : "normal",
}: {
  children: ReactNode;
  muted?: boolean;
  tone?: keyof typeof badgeStyles;
}) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${badgeStyles[tone]}`}>{children}</span>
  );
}

const inputStyles =
  "block min-h-11 w-full rounded-md border border-stone-400 bg-white px-3 py-2 text-base aria-invalid:border-red-600";

type FieldProps = { label: string; name: string; hint?: string; error?: string };
// A page can hold several forms with a field of the same name, so names cannot be ids.
type Frame = FieldProps & { id: string };

function FieldFrame({ label, id, hint, error, children }: Frame & { children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-stone-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

const described = ({ id, name, hint, error }: Frame) => ({
  id,
  name,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
});

export function Field({ label, name, hint, error, ...props }: FieldProps & Omit<ComponentProps<"input">, "name">) {
  const frame = { id: useId(), label, name, hint, error };
  return (
    <FieldFrame {...frame}>
      <input className={inputStyles} {...props} {...described(frame)} />
    </FieldFrame>
  );
}

export function SelectField({
  label,
  name,
  hint,
  error,
  children,
  ...props
}: FieldProps & Omit<ComponentProps<"select">, "name">) {
  const frame = { id: useId(), label, name, hint, error };
  return (
    <FieldFrame {...frame}>
      <select className={inputStyles} {...props} {...described(frame)}>
        {children}
      </select>
    </FieldFrame>
  );
}

export function TextAreaField({
  label,
  name,
  hint,
  error,
  ...props
}: FieldProps & Omit<ComponentProps<"textarea">, "name">) {
  const frame = { id: useId(), label, name, hint, error };
  return (
    <FieldFrame {...frame}>
      <textarea rows={4} className={inputStyles} {...props} {...described(frame)} />
    </FieldFrame>
  );
}

/** A small text button inside a list row. */
export function RowButton(props: ComponentProps<"button">) {
  return <button className="min-h-11 text-sm text-teal-800 underline" {...props} />;
}

export function Progress({ done, total }: { done: number; total: number }) {
  if (total === 0) return <p className="text-sm text-stone-600">No topics yet</p>;
  const percent = Math.floor((done / total) * 100);
  return (
    <div>
      <p className="mb-1 text-sm text-stone-600 tabular-nums">
        {percent}% complete, {done} of {total} topics
      </p>
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-stone-200">
        <div className="h-full bg-teal-700" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
