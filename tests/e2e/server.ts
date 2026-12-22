/** Starts the built app against its own empty database, and removes that database afterwards. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import { createTestDatabase } from "../test-database";
import { MAIL_DIR } from "./mail";

const port = process.env.PORT ?? "3100";
const { urls, drop } = await createTestDatabase();
await rm(MAIL_DIR, { recursive: true, force: true });

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", port], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "production",
    APP_URL: `http://localhost:${port}`,
    AUTH_SECRET: randomBytes(32).toString("base64"),
    DATABASE_APP_URL: urls.app,
    DATABASE_AUTH_URL: urls.auth,
    SMTP_URL: "",
    MAIL_DIR,
  },
});

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", async (code) => {
  await drop();
  process.exit(code ?? 0);
});
