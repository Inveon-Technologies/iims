import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";

export const metadata: Metadata = { title: "Check your email" };

export default function CheckEmailPage() {
  return (
    <AuthShell title="Check your email">
      <p>We have sent you a link. Open it to confirm your email address and continue.</p>
      <p className="mt-4 text-sm text-stone-600">
        Nothing there? Look in your spam folder, or{" "}
        <Link href="/sign-in" className="text-teal-800 underline">
          sign in
        </Link>{" "}
        to get a new link.
      </p>
    </AuthShell>
  );
}
