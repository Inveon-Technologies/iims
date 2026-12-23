import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";
import { runAsUser, type Transaction } from "./as-user";
import * as schema from "./schema";

const authTables = {
  user: schema.user,
  session: schema.session,
  account: schema.account,
  twoFactor: schema.twoFactor,
  verification: schema.verification,
  rateLimit: schema.rateLimit,
};

type Databases = { app: NodePgDatabase; auth: NodePgDatabase<typeof authTables> };

// Kept on globalThis so that hot reload in development does not open new pools.
const store = globalThis as typeof globalThis & { lmsDatabases?: Databases };

function pool(connectionString: string) {
  const created = new Pool({ connectionString, max: 10, connectionTimeoutMillis: 5_000 });
  // Without a listener, a dropped idle connection would stop the whole process.
  created.on("error", (error) => console.error("Idle database connection failed:", error.message));
  return created;
}

export function databases(): Databases {
  return (store.lmsDatabases ??= {
    app: drizzle(pool(env().DATABASE_APP_URL)),
    auth: drizzle(pool(env().DATABASE_AUTH_URL), { schema: authTables }),
  });
}

export const asUser = <T>(userId: string, work: (tx: Transaction) => Promise<T>) =>
  runAsUser(databases().app, userId, work);

/** For the public enquiry form. A visitor can only call functions, because every table is empty to them. */
export const asVisitor = <T>(work: (tx: Transaction) => Promise<T>) => runAsUser(databases().app, "", work);
