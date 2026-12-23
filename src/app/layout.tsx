import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "IIMS: Inveon Institute Management System", template: "%s · IIMS" },
  description: "Run every branch of your institute in one place.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Pages are built per request because each one needs its own security policy nonce.
  await connection();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
