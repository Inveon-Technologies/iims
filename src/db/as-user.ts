import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export type Transaction = Parameters<Parameters<NodePgDatabase["transaction"]>[0]>[0];

/**
 * Runs queries on behalf of one signed-in person. The database's row-level security
 * reads app.user_id, so without this wrapper every query returns nothing.
 */
export function runAsUser<T>(db: NodePgDatabase, userId: string, work: (tx: Transaction) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return work(tx);
  });
}

/** Finds the PostgreSQL error inside the wrapper Drizzle throws. */
export function databaseError(error: unknown): { code?: string; message: string; constraint?: string } | null {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ("severity" in current) return current as Error & { code?: string; constraint?: string };
  }
  return null;
}
