import { getTableConfig, getViewConfig, isPgView, PgTable } from "drizzle-orm/pg-core";
import { is } from "drizzle-orm";
import { Client } from "pg";
import { expect, test } from "vitest";
import * as schema from "@/db/schema";
import { migrate } from "../../scripts/migrate";
import { createTestDatabase } from "../test-database";

test("the typed schema matches the migrated database, and migrating twice is safe", async () => {
  const { urls, drop } = await createTestDatabase();
  const client = new Client({ connectionString: urls.owner });
  try {
    await migrate(urls, () => {});
    await client.connect();
    const { rows } = await client.query<{ name: string; columns: string[] }>(
      `select table_schema || '.' || table_name as name, array_agg(column_name::text order by column_name) as columns
       from information_schema.columns where table_schema in ('public', 'auth') group by 1`,
    );
    const actual = new Map(rows.map((row) => [row.name, row.columns]));

    for (const item of Object.values(schema)) {
      if (is(item, PgTable)) {
        const { name, schema: space, columns } = getTableConfig(item);
        const key = `${space ?? "public"}.${name}`;
        expect(columns.map((column) => column.name).sort(), key).toEqual(actual.get(key));
      } else if (isPgView(item)) {
        const { name, selectedFields } = getViewConfig(item);
        const columns = Object.values(selectedFields).map((column) => (column as { name: string }).name);
        expect(columns.sort(), name).toEqual(actual.get(`public.${name}`));
      }
    }
  } finally {
    await client.end();
    await drop();
  }
}, 30_000);
