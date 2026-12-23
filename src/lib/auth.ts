import "server-only";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins/two-factor";
import { databases } from "@/db";
import { env } from "./env";
import { sendMail } from "./mail";

function createAuth() {
  const { APP_URL, AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = env();
  return betterAuth({
    appName: "Inveon LMS",
    baseURL: APP_URL,
    secret: AUTH_SECRET,
    database: drizzleAdapter(databases().auth, { provider: "pg" }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) =>
        sendMail({
          to: user.email,
          subject: "Reset your Inveon LMS password",
          lines: [
            `Hello ${user.name},`,
            "Use the button below to choose a new password. It works for one hour.",
            "If you did not ask for this, you can ignore this email.",
          ],
          action: { label: "Choose a new password", url },
        }),
      // The sign-up page gives the same answer either way, so it never reveals who has an account.
      onExistingUserSignUp: ({ user }) =>
        sendMail({
          to: user.email,
          subject: "You already have an Inveon LMS account",
          lines: [
            `Hello ${user.name},`,
            "Someone tried to create an account with this email address, but you already have one.",
            "You can sign in, or choose a new password from the sign-in page.",
          ],
          action: { label: "Sign in", url: `${APP_URL}/sign-in` },
        }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url }) =>
        sendMail({
          to: user.email,
          subject: "Confirm your email for Inveon LMS",
          lines: [`Hello ${user.name},`, "Confirm your email address to finish creating your account."],
          action: { label: "Confirm email", url },
        }),
    },
    socialProviders:
      GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
        ? { google: { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET } }
        : {},
    // Covers the sign-in with a password. Someone who uses Google is checked by Google.
    plugins: [twoFactor({ issuer: "Inveon LMS" })],
    // Stored in the database so that limits hold when several copies of the app run.
    rateLimit: { enabled: process.env.NODE_ENV === "production", storage: "database" },
  });
}

let cached: ReturnType<typeof createAuth> | undefined;
export const auth = () => (cached ??= createAuth());
