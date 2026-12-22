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

/**
 * Branch A1 gets two batches. Morning has teacherA1, studentA1 and studentA1b, and its course has one topic.
 * Evening has teacherA1b and studentA1c, and another course.
 */
export async function addClasses({ as, owner, addUser, join, instituteA, branchA1 }: Awaited<ReturnType<typeof createPeople>>) {
  for (const [name, role] of [["teacherA1b", "teacher"], ["studentA1b", "student"], ["studentA1c", "student"]]) {
    await addUser(name);
    await join("adminA1", name, role, instituteA, branchA1);
  }
  const { rows } = await owner.query("select id, user_id from memberships");
  const member: Record<string, string> = Object.fromEntries(rows.map((row) => [row.user_id, row.id]));
  const add = async (person: string, table: string, row: Record<string, unknown>) => {
    const full = { id: randomUUID(), institute_id: instituteA, ...row };
    const places = Object.keys(full).map((_, index) => `$${index + 1}`);
    await as(person, (db) => db.query(`insert into ${table} (${Object.keys(full)}) values (${places})`, Object.values(full)), true);
    return full.id;
  };
  const course = await add("ownerA", "courses", { name: "Python" });
  const subject = await add("ownerA", "subjects", { name: "Basics" });
  await add("ownerA", "course_subjects", { course_id: course, subject_id: subject, position: 1 });
  const chapter = await add("ownerA", "chapters", { subject_id: subject, name: "One", position: 1 });
  const topic = await add("ownerA", "topics", { subject_id: subject, chapter_id: chapter, name: "Loops", position: 1 });
  const makeBatch = async (name: string, courseId: string, people: string[]) => {
    const batch = await add("adminA1", "batches", {
      branch_id: branchA1, course_id: courseId, name, created_by: "adminA1",
      starts_on: "2027-01-04", weekdays: [1], starts_at: "09:00", ends_at: "10:00",
    });
    for (const person of people) {
      await add("adminA1", "batch_members", { branch_id: branchA1, batch_id: batch, membership_id: member[person] });
    }
    return batch;
  };
  const batch = await makeBatch("Morning", course, ["teacherA1", "studentA1", "studentA1b"]);
  const otherBatch = await makeBatch("Evening", await add("ownerA", "courses", { name: "Design" }), ["teacherA1b", "studentA1c"]);
  return { member, subject, topic, batch, otherBatch };
}
