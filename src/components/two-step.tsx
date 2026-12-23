"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { renderSVG } from "uqr";
import { authClient } from "@/lib/auth-client";
import { Form, useSubmit } from "./auth-forms";
import { Field, Notice } from "./ui";

type Setup = { uri: string; codes: string[] };

/** Turns the second step on: password, then the QR code, then a first code to prove that it works. */
export function TurnOnTwoStep() {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup>();
  const start = useSubmit(
    ({ password }) => authClient.twoFactor.enable({ password }),
    (data) => data && "totpURI" in data && data.totpURI && setSetup({ uri: data.totpURI, codes: data.backupCodes ?? [] }),
  );
  const finish = useSubmit(({ code }) => authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") }), () => router.refresh());

  if (!setup) {
    return (
      <Form state={start} submit="Turn on two steps">
        <Field label="Your password" name="password" type="password" autoComplete="current-password" required />
      </Form>
    );
  }
  const secret = new URL(setup.uri).searchParams.get("secret") ?? "";
  return (
    <ol className="list-decimal space-y-6 pl-5">
      <li>
        <p>Open an app such as Google Authenticator or Microsoft Authenticator on your phone and scan this code.</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn here, so the secret goes nowhere else */}
        <img alt="QR code for the app" src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(setup.uri))}`} className="my-3 size-48 rounded-lg border border-stone-200 bg-white" />
        <p className="text-sm text-stone-600">Setting it up on this phone? Type this into the app: <span className="font-mono break-all select-all">{secret}</span></p>
      </li>
      <li>
        <p>Write down these spare codes. Each signs you in once if you lose your phone.</p>
        <ul className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-3 font-mono text-sm select-all">{setup.codes.map((code) => <li key={code}>{code}</li>)}</ul>
      </li>
      <li>
        <p className="mb-3">Type the 6 numbers that the app shows now.</p>
        <Form state={finish} submit="Finish">
          <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={8} />
        </Form>
      </li>
    </ol>
  );
}

export function TurnOffTwoStep() {
  const router = useRouter();
  const [codes, setCodes] = useState<string[]>();
  const off = useSubmit(({ password }) => authClient.twoFactor.disable({ password }), () => router.refresh());
  const fresh = useSubmit(({ password }) => authClient.twoFactor.generateBackupCodes({ password }), (data) => setCodes(data?.backupCodes));
  const summary = "flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800";
  return (
    <>
      <details>
        <summary className={summary}>Get new spare codes</summary>
        {codes ? (
          <Notice tone="success">
            <p>Write these down. The old ones no longer work.</p>
            <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-sm select-all">{codes.map((code) => <li key={code}>{code}</li>)}</ul>
          </Notice>
        ) : (
          <Form state={fresh} submit="Make new codes"><Field label="Your password" name="password" type="password" autoComplete="current-password" required /></Form>
        )}
      </details>
      <details>
        <summary className={summary}>Turn it off</summary>
        <Form state={off} submit="Turn off two steps"><Field label="Your password" name="password" type="password" autoComplete="current-password" required /></Form>
      </details>
    </>
  );
}
