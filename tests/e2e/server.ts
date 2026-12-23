/** Starts the built app against its own empty database, and removes that database afterwards. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { createTestDatabase } from "../test-database";
import { MAIL_DIR } from "./mail";
import { startClaude, startMeta } from "./assistants";
import { startRazorpay } from "./razorpay";

const port = process.env.PORT ?? "3100";
const { urls, drop } = await createTestDatabase();
await rm(MAIL_DIR, { recursive: true, force: true });

// Stands in for WhatsApp. It saves what it receives, and refuses numbers that end in 0000.
const whatsappPort = Number(port) + 1;
createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const message = JSON.parse(body);
  await mkdir(MAIL_DIR, { recursive: true });
  const received = { path: request.url, authorization: request.headers.authorization, message };
  await writeFile(path.join(MAIL_DIR, `whatsapp-${message.to}.json`), JSON.stringify(received));
  const refused = message.to.endsWith("0000");
  response.writeHead(refused ? 400 : 200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(refused ? { error: { code: 131026 } } : { messages: [{ id: "wamid.test" }] }));
}).listen(whatsappPort, "127.0.0.1");

const razorpayPort = Number(port) + 2;
startRazorpay(razorpayPort);
const metaPort = Number(port) + 3;
startMeta(metaPort);
const claudePort = Number(port) + 4;
startClaude(claudePort);
// Lets a test run the script that adds Inveon's staff.
await mkdir(MAIL_DIR, { recursive: true });
await writeFile(path.join(MAIL_DIR, "database-url"), urls.owner);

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
    WHATSAPP_API_URL: `http://127.0.0.1:${whatsappPort}`,
    RAZORPAY_API_URL: `http://127.0.0.1:${razorpayPort}`,
    RAZORPAY_KEY_ID: "rzp_live_inveon123",
    RAZORPAY_KEY_SECRET: "right-secret",
    META_API_URL: `http://127.0.0.1:${metaPort}`,
    ANTHROPIC_API_URL: `http://127.0.0.1:${claudePort}`,
    ANTHROPIC_API_KEY: "test-key",
    REMINDER_SECONDS: "1",
    // Any address that answers will do.
    ANDROID_APP_URL: `http://localhost:${port}/api/health`,
  },
});

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => server.kill(signal));
server.on("exit", async (code) => {
  await drop();
  process.exit(code ?? 0);
});
