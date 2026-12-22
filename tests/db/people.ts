/** Two customers with branches and people, and helpers to act as any one of them. */
import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import type { DatabaseUrls } from "../../scripts/migrate";
import { createTestDatabase } from "../test-database";

export const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function helpers(app: Pool, owner: Pool) {
  /** Runs queries as one person and always rolls back unless asked to keep the result. */
  async function as<T>(userId: string | null, work: (db: PoolClient) => Promise<T>, keep = false): Promise<T> {
    const db = await app.connect();
    try {
      await db.query("begin");
      if (userId) await db.query("select set_config('app.user_id', $1, true)", [userId]);
      const result = await work(db);
      await db.query(keep ? "commit" : "rollback");
      return result;
    } catch (error) {
      await db.query("rollback");
      throw error;
    } finally {
      db.release();
    }
  }

  const count = (userId: string | null, query: string, values: unknown[] = []) =>
    as(userId, async (db) => (await db.query(query, values)).rowCount);

  async function addUser(id: string, verified = true) {
    await owner.query(`insert into auth."user" (id, name, email, email_verified) values ($1, $1, $2, $3)`, [
      id,
      `${id}@example.com`,
      verified,
    ]);
  }

  const createInstitute = (userId: string, slug: string) =>
    as(
      userId,
      async (db) => (await db.query("select create_institute($1, $2) as id", [`Institute ${slug}`, slug])).rows[0].id as string,
      true,
    );

  const createBranch = (userId: string, instituteId: string, code: string) =>
    as(
      userId,
      async (db) =>
        (
          await db.query("insert into branches (institute_id, name, code) values ($1, $2, $3) returning id", [
            instituteId,
            `Branch ${code}`,
            code,
          ])
        ).rows[0].id as string,
      true,
    );

  async function invite(
    db: PoolClient,
    from: string,
    to: string,
    role: string,
    instituteId: string,
    branchId: string,
    token: string,
  ) {
    await db.query(
      `insert into invitations (institute_id, branch_id, email, role, token_hash, invited_by, expires_at)
       values ($1, $2, $3, $4, $5, $6, now() + interval '7 days')`,
      [instituteId, branchId, `${to}@example.com`.toLowerCase(), role, hash(token), from],
    );
  }

  const accept = (userId: string, token: string, keep = true) =>
    as(userId, (db) => db.query("select accept_invitation($1)", [hash(token)]), keep);

  async function join(from: string, to: string, role: string, instituteId: string, branchId: string) {
    const token = randomUUID();
    await as(from, (db) => invite(db, from, to, role, instituteId, branchId, token), true);
    await accept(to, token);
  }

  return { as, count, addUser, createInstitute, createBranch, invite, accept, join };
}

/** Institute A has branches A1 and A2. Institute B is a different customer. */
export async function createPeople() {
  const { urls, drop }: { urls: DatabaseUrls; drop: () => Promise<void> } = await createTestDatabase();
  const app = new Pool({ connectionString: urls.app });
  const owner = new Pool({ connectionString: urls.owner });
  const help = helpers(app, owner);
  const { addUser, createInstitute, createBranch, join } = help;

  for (const id of ["ownerA", "adminA1", "adminA2", "teacherA1", "studentA1", "studentA2", "ownerB", "teacherB1", "outsider"]) {
    await addUser(id);
  }
  await addUser("unverified", false);

  const instituteA = await createInstitute("ownerA", "a");
  const branchA1 = await createBranch("ownerA", instituteA, "A1");
  const branchA2 = await createBranch("ownerA", instituteA, "A2");
  const instituteB = await createInstitute("ownerB", "b");
  const branchB1 = await createBranch("ownerB", instituteB, "B1");

  await join("ownerA", "adminA1", "branch_admin", instituteA, branchA1);
  await join("ownerA", "adminA2", "branch_admin", instituteA, branchA2);
  await join("adminA1", "teacherA1", "teacher", instituteA, branchA1);
  await join("adminA1", "studentA1", "student", instituteA, branchA1);
  await join("adminA2", "studentA2", "student", instituteA, branchA2);
  await join("ownerB", "teacherB1", "teacher", instituteB, branchB1);

  return {
    ...help, urls, owner, instituteA, branchA1, branchA2, instituteB, branchB1,
    close: async () => {
      await app.end();
      await owner.end();
      await drop();
    },
  };
}
