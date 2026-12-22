import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Stops a live server from starting with missing settings.
  const { env } = await import("@/lib/env");
  env();
  const { startReminders } = await import("@/lib/reminders");
  startReminders();
}

/** Writes each server error as one JSON line and, when set up, posts it to an alert address. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const digest =
    typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : undefined;
  const report = {
    level: "error",
    time: new Date().toISOString(),
    // Database errors list the values used in the query, which can be personal data.
    message: (error instanceof Error ? error.message : String(error)).split("\nparams:")[0],
    digest,
    method: request.method,
    // The route pattern, not the address, because addresses can contain invitation secrets.
    route: context.routePath,
    type: context.routeType,
  };
  console.error(JSON.stringify(report));

  const webhook = process.env.ERROR_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...report, text: `${report.method} ${report.route}: ${report.message}` }),
      signal: AbortSignal.timeout(3_000),
    });
  } catch {
    console.error(JSON.stringify({ level: "error", message: "The error alert could not be delivered." }));
  }
};
