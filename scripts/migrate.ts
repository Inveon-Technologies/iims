/**
 * Prepares the database: creates the two limited runtime roles, then applies any
 * SQL files in db/migrations that have not run yet. Safe to run on every deploy.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "pg";

const MIGRATIONS_DIR = path.join(import.meta.dirname, "../db/migrations");
const LOCK_ID = 7_261_001;

export type DatabaseUrls = { owner: string; app: string; auth: string };

async function canLogIn(url: string) {
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

/** Creates a limited user, or gives it the new password when the one in its URL has changed. */
async function ensureRole(client: Client, role: string, url: string) {
  const { username, password } = new URL(url);
  if (decodeURIComponent(username) !== role) {
    throw new Error(`Expected the ${role} user in its database URL, found "${username}".`);
  }
  if (!password) throw new Error(`The database URL for ${role} needs a password.`);

  if (await canLogIn(url)) return;

  const { rowCount } = await client.query("select 1 from pg_roles where rolname = $1", [role]);
  const { rows } = await client.query<{ statement: string }>(
    `select format('${rowCount ? "alter" : "create"} role %I login password %L', $1::text, $2::text) as statement`,
    [role, decodeURIComponent(password)],
  );
  await client.query(rows[0].statement);
}

export async function migrate(urls: DatabaseUrls, log: (line: string) => void = console.log) {
  const client = new Client({ connectionString: urls.owner });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_ID]);
    await ensureRole(client, "lms_app", urls.app);
    await ensureRole(client, "lms_auth", urls.auth);
    await client.query("create schema if not exists migrations");
    await client.query(
      `create table if not exists migrations.applied (
         name text primary key, checksum text not null, applied_at timestamptz not null default now())`,
    );

    const { rows } = await client.query<{ name: string; checksum: string }>(
      "select name, checksum from migrations.applied",
    );
    const applied = new Map(rows.map((row) => [row.name, row.checksum]));
    const files = (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith(".sql")).sort();

    for (const file of files) {
      const statements = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      const checksum = createHash("sha256").update(statements).digest("hex");
      if (applied.has(file)) {
        if (applied.get(file) !== checksum) {
          throw new Error(`${file} was changed after it was applied. Add a new migration instead.`);
        }
        continue;
      }
      await client.query("begin");
      try {
        await client.query(statements);
        await client.query("insert into migrations.applied (name, checksum) values ($1, $2)", [file, checksum]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Migration ${file} failed`, { cause: error });
      }
      log(`Applied ${file}`);
    }
    log("Database is up to date.");
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { DATABASE_OWNER_URL, DATABASE_APP_URL, DATABASE_AUTH_URL } = process.env;
  if (!DATABASE_OWNER_URL || !DATABASE_APP_URL || !DATABASE_AUTH_URL) {
    console.error("Set DATABASE_OWNER_URL, DATABASE_APP_URL and DATABASE_AUTH_URL first.");
    process.exit(1);
  }
  await migrate({ owner: DATABASE_OWNER_URL, app: DATABASE_APP_URL, auth: DATABASE_AUTH_URL });
}
