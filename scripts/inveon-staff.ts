/** Lets someone into the Inveon admin screens: npm run inveon:staff -- add person@example.com */
import { Client } from "pg";

const [action, email] = process.argv.slice(2);
const url = process.env.DATABASE_OWNER_URL;
if (!url || !["add", "remove"].includes(action) || !email) {
  console.error("Set DATABASE_OWNER_URL, then use: npm run inveon:staff -- add|remove person@example.com");
  process.exit(1);
}
const client = new Client({ connectionString: url });
await client.connect();
try {
  const { rows } = await client.query<{ id: string }>(
    `select id from auth."user" where lower(email) = lower($1) and email_verified`, [email],
  );
  if (rows.length === 0) throw new Error("Nobody has signed up with this email and confirmed it.");
  await client.query(
    action === "add"
      ? "insert into inveon_staff (user_id) values ($1) on conflict do nothing"
      : "delete from inveon_staff where user_id = $1",
    [rows[0].id],
  );
  console.log(action === "add" ? "Added." : "Removed.");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await client.end();
}
