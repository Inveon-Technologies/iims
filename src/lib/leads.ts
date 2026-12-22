import "server-only";
import { sql } from "drizzle-orm";
import { asVisitor } from "@/db";
import { env } from "./env";
import { logError } from "./log-error";
import { fetchLead, isTestLead, type Lead } from "./meta";
import { unseal } from "./seal";
import { SendProblem } from "./whatsapp";

const AT_ONCE = 5;
const MAX_ATTEMPTS = 6;

type Waiting = { id: string; external_id: string; page_id: string; attempts: number; sealed: string | null };

async function fetchOne(event: Waiting) {
  let lead: Lead | null = null;
  let problem: string | null = null;
  let retryAt: Date | null = null;
  try {
    const { AUTH_SECRET, META_API_URL } = env();
    const token = event.sealed && unseal(AUTH_SECRET, event.sealed);
    if (!token) throw new SendProblem("The saved access token cannot be read. The owner must connect the page again.");
    lead = await fetchLead({ apiUrl: META_API_URL, token }, event.external_id);
    if (isTestLead(lead)) problem = "This was a test from Meta, and it arrived. Nothing else to do.";
  } catch (error) {
    const known = error instanceof SendProblem;
    if (!known) logError("A lead could not be read", error);
    problem = known ? error.message : "Something went wrong while fetching this lead.";
    // Waits 5, 10, 20, 40 and 80 minutes between tries.
    if (known && error.temporary && event.attempts < MAX_ATTEMPTS) {
      retryAt = new Date(Date.now() + 5 * 60_000 * 2 ** (event.attempts - 1));
    }
  }
  await asVisitor((tx) =>
    tx.execute(sql`select finish_lead(${event.id}, ${JSON.stringify(lead)}, ${problem}, ${retryAt?.toISOString() ?? null})`),
  );
}

/** Fetches what people filled in and adds them to the enquiries. */
export async function checkLeads() {
  for (;;) {
    const { rows } = await asVisitor((tx) => tx.execute<Waiting>(sql`select * from claim_leads(${AT_ONCE})`));
    await Promise.all(rows.map(fetchOne));
    if (rows.length < AT_ONCE) return;
  }
}
