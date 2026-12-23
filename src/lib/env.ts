import "server-only";
import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const schema = z.object({
  APP_URL: z.url().transform((url) => url.replace(/\/+$/, "")),
  AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
  DATABASE_APP_URL: z.string().min(1),
  DATABASE_AUTH_URL: z.string().min(1),
  SMTP_URL: optional,
  MAIL_FROM: z.string().default("IIMS <no-reply@example.com>"),
  // Saves emails to a folder instead of sending them. For development and tests.
  MAIL_DIR: optional,
  WHATSAPP_API_URL: z.url().default("https://graph.facebook.com/v26.0"),
  // Notifications in the phone app. The token is needed only when Expo's extra protection is on.
  EXPO_PUSH_URL: z.url().default("https://exp.host/--/api/v2/push/send"),
  EXPO_ACCESS_TOKEN: optional,
  // Proof for Apple and Google that the phone app belongs to this site, so that links open in it.
  APP_ID: z.string().default("com.inveontechnologies.iims"),
  APPLE_TEAM_ID: optional,
  // Where the page /app gets the Android app. .github/workflows/apk.yml puts it there.
  ANDROID_APP_URL: z.url().default("https://github.com/Inveon-Technologies/iims/releases/download/android-app/iims.apk"),
  ANDROID_CERTIFICATES: optional,
  // Facebook and Instagram leads. Each institute saves its own page and token.
  META_API_URL: z.url().default("https://graph.facebook.com/v26.0"),
  // Inveon's own key for the assistant that checks assignments. Without it, the assistant is hidden.
  ANTHROPIC_API_KEY: optional,
  ANTHROPIC_API_URL: z.url().default("https://api.anthropic.com"),
  AI_CHECKS_PER_MONTH: z.coerce.number().int().min(0).default(500),
  // Inveon's own account, for the subscriptions of institutes. Each institute saves its own keys for fees.
  RAZORPAY_KEY_ID: optional,
  RAZORPAY_KEY_SECRET: optional,
  RAZORPAY_API_URL: z.url().default("https://api.razorpay.com/v1"),
  // How often the app looks for reminders to send and payments to check.
  REMINDER_SECONDS: z.coerce.number().int().min(1).default(60),
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  ERROR_WEBHOOK_URL: optional,
});

type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Read on first use, not on import, so the app can be built without secrets. */
export function env(): Env {
  if (cached) return cached;
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Settings are missing or wrong:\n${problems.join("\n")}`);
  }
  if (process.env.NODE_ENV === "production" && !result.data.SMTP_URL && !result.data.MAIL_DIR) {
    throw new Error("Set SMTP_URL so that the app can send email.");
  }
  return (cached = result.data);
}
