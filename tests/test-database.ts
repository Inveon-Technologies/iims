import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { migrate, type DatabaseUrls } from "../scripts/migrate";

const withDatabase = (url: string, name: string) => {
  const result = new URL(url);
  result.pathname = `/${name}`;
  return result.href;
};

/** Makes an empty database with every migration applied, and a function that removes it. */
export async function createTestDatabase(): Promise<{ urls: DatabaseUrls; drop: () => Promise<void> }> {
  // Needs a server user that may create databases, unlike the everyday owner.
  const admin = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
  const name = `lms_test_${randomBytes(4).toString("hex")}`;

  const run = async (statement: string) => {
    const client = new Client({ connectionString: admin });
    await client.connect();
    try {
      await client.query(statement);
    } finally {
      await client.end();
    }
  };
  const limited = (user: string) => {
    const url = new URL(withDatabase(admin, name));
    url.username = user;
    url.password = user;
    return url.href;
  };

  await run(`create database ${name}`);
  const urls = { owner: withDatabase(admin, name), app: limited("lms_app"), auth: limited("lms_auth") };
  await migrate(urls, () => {});
  return { urls, drop: () => run(`drop database ${name} with (force)`) };
}
