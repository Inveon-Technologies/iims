"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode, type SubmitEvent } from "react";
import { stopNotifications } from "@/components/phone-notifications";
import { authClient } from "@/lib/auth-client";
import { Button, Field, Notice } from "./ui";

type Failure = { status: number; code?: string; message?: string };

function describe(error: Failure): string {
  if (error.status === 429) return "Too many tries. Wait a minute, then try again.";
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "The email or password is not correct.";
    case "EMAIL_NOT_VERIFIED":
      return "Confirm your email first. We have sent you a new link.";
    case "PASSWORD_TOO_SHORT":
      return "Use a password with at least 10 characters.";
    case "INVALID_TOKEN":
      return "This link has expired or was already used. Ask for a new one.";
    default:
      return "Something went wrong. Please try again.";
  }
}

/** Shared behaviour: one request at a time, and one place for errors. */
function useSubmit(send: (values: Record<string, string>) => Promise<{ error: Failure | null }>, done: () => void) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(undefined);
    try {
      const result = await send(values);
      if (result.error) setError(describe(result.error));
      else done();
    } catch {
      setError("We could not reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }
  return { error, busy, onSubmit };
}

function Form({
  state,
  submit,
  children,
}: {
  state: ReturnType<typeof useSubmit>;
  submit: string;
  children: ReactNode;
}) {
  return (
    <form method="post" onSubmit={state.onSubmit} className="space-y-4">
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {children}
      <Button className="w-full" disabled={state.busy}>
        {state.busy ? "Please wait…" : submit}
      </Button>
    </form>
  );
}

const withNext = (path: string, next: string) => (next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`);

function GoogleButton({ next }: { next: string }) {
  return (
    <Button
      type="button"
      variant="secondary"
      className="mt-4 w-full"
      onClick={() => authClient.signIn.social({ provider: "google", callbackURL: next })}
    >
      Continue with Google
    </Button>
  );
}

export function SignInForm({ next, google }: { next: string; google: boolean }) {
  const state = useSubmit(
    ({ email, password }) => authClient.signIn.email({ email, password, callbackURL: next }),
    // A full page load makes sure nothing cached from before sign-in is shown.
    () => window.location.assign(next),
  );
  return (
    <>
      <Form state={state} submit="Sign in">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      </Form>
      {google && <GoogleButton next={next} />}
      <p className="mt-6 flex justify-between text-sm text-teal-800">
        <Link href="/forgot-password" className="underline">
          Forgot your password?
        </Link>
        <Link href={withNext("/sign-up", next)} className="underline">
          Create an account
        </Link>
      </p>
    </>
  );
}

export function SignUpForm({ next, email, google }: { next: string; email?: string; google: boolean }) {
  const router = useRouter();
  const state = useSubmit(
    (values) =>
      authClient.signUp.email({
        name: values.name.trim(),
        email: values.email,
        password: values.password,
        callbackURL: next,
      }),
    () => router.push("/check-email"),
  );
  return (
    <>
      <Form state={state} submit="Create account">
        <Field label="Your name" name="name" autoComplete="name" required maxLength={100} />
        <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={email} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          hint="At least 10 characters."
        />
      </Form>
      {google && <GoogleButton next={next} />}
      <p className="mt-6 text-sm">
        Already have an account?{" "}
        <Link href={withNext("/sign-in", next)} className="text-teal-800 underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const state = useSubmit(
    ({ email }) => authClient.requestPasswordReset({ email, redirectTo: "/reset-password" }),
    () => setSent(true),
  );
  if (sent) {
    return <Notice tone="success">If that email has an account, a link to choose a new password is on its way.</Notice>;
  }
  return (
    <Form state={state} submit="Send link">
      <Field label="Email" name="email" type="email" autoComplete="email" required />
    </Form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const state = useSubmit(
    ({ password }) => authClient.resetPassword({ newPassword: password, token }),
    () => router.push("/sign-in?reset=1"),
  );
  return (
    <Form state={state} submit="Save new password">
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={10}
        maxLength={128}
        hint="At least 10 characters. You will be signed out on every device."
      />
    </Form>
  );
}

export function SignOutButton({ className = "text-stone-700" }: { className?: string }) {
  return (
    <button
      type="button"
      className={`min-h-11 text-sm underline ${className}`}
      onClick={async () => {
        await stopNotifications();
        await authClient.signOut();
        // A full page load clears everything the browser kept from the signed-in pages.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/sign-in");
      }}
    >
      Sign out
    </button>
  );
}
