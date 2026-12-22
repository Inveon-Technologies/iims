"use client";

import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <AuthShell title="Something went wrong">
      <p className="mb-6">
        The problem has been recorded. Please try again.
        {error.digest && <span className="mt-2 block text-sm text-stone-600">Reference: {error.digest}</span>}
      </p>
      <Button onClick={reset}>Try again</Button>
    </AuthShell>
  );
}
