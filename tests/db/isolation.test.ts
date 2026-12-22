/**
 * Tries to cross every boundary between institutes, branches and roles, using the same
 * limited database user as the app. These checks go straight to the database, so they
 * hold even if a screen or server action forgets its own check.
 */
import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { DatabaseUrls } from "../../scripts/migrate";
import { createTestDatabase } from "../test-database";

let urls: DatabaseUrls;
let drop: () => Promise<void>;
let app: Pool;
let owner: Pool;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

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

// Institute A has branches A1 and A2. Institute B is a different customer.
let instituteA: string, branchA1: string, branchA2: string;
let instituteB: string, branchB1: string;

beforeAll(async () => {
  ({ urls, drop } = await createTestDatabase());
  app = new Pool({ connectionString: urls.app });
  owner = new Pool({ connectionString: urls.owner });

  for (const id of ["ownerA", "adminA1", "adminA2", "teacherA1", "studentA1", "studentA2", "ownerB", "teacherB1", "outsider"]) {
    await addUser(id);
  }
  await addUser("unverified", false);

  instituteA = await createInstitute("ownerA", "a");
  branchA1 = await createBranch("ownerA", instituteA, "A1");
  branchA2 = await createBranch("ownerA", instituteA, "A2");
  instituteB = await createInstitute("ownerB", "b");
  branchB1 = await createBranch("ownerB", instituteB, "B1");

  await join("ownerA", "adminA1", "branch_admin", instituteA, branchA1);
  await join("ownerA", "adminA2", "branch_admin", instituteA, branchA2);
  await join("adminA1", "teacherA1", "teacher", instituteA, branchA1);
  await join("adminA1", "studentA1", "student", instituteA, branchA1);
  await join("adminA2", "studentA2", "student", instituteA, branchA2);
  await join("ownerB", "teacherB1", "teacher", instituteB, branchB1);
}, 60_000);

afterAll(async () => {
  await app?.end();
  await owner?.end();
  await drop?.();
});

describe("reading", () => {
  const tables = ["institutes", "branches", "memberships", "audit_log", "member_directory", "audit_entries"];

  test.each(tables)("%s shows nothing without a signed-in person", async (table) => {
    expect(await count(null, `select * from ${table}`)).toBe(0);
  });

  test.each(tables)("%s shows nothing to someone with no institute", async (table) => {
    expect(await count("outsider", `select * from ${table}`)).toBe(0);
  });

  test.each(tables)("%s never shows one customer's rows to another", async (table) => {
    const column = table === "institutes" ? "id" : "institute_id";
    expect(await count("ownerB", `select * from ${table} where ${column} = $1`, [instituteA])).toBe(0);
    expect(await count("ownerB", `select * from ${table} where ${column} = $1`, [instituteB])).toBeGreaterThan(0);
  });

  test("invitations are hidden from other customers, teachers and students", async () => {
    const query = "select id from invitations where institute_id = $1";
    expect(await count("ownerA", query, [instituteA])).toBe(5);
    for (const person of ["ownerB", "teacherA1", "studentA1", "outsider", null]) {
      expect(await count(person, query, [instituteA])).toBe(0);
    }
  });

  test("an owner sees every branch, others only their own", async () => {
    const branches = async (person: string) =>
      as(person, async (db) => (await db.query("select id from branches")).rows.map((row) => row.id).sort());
    expect(await branches("ownerA")).toEqual([branchA1, branchA2].sort());
    for (const person of ["adminA1", "teacherA1", "studentA1"]) expect(await branches(person)).toEqual([branchA1]);
  });

  test("a branch admin sees only the people and history of their own branch", async () => {
    const people = await as("adminA1", async (db) => (await db.query("select user_id from member_directory")).rows);
    expect(people.map((row) => row.user_id).sort()).toEqual(["adminA1", "studentA1", "teacherA1"]);
    expect(await count("adminA1", "select * from audit_entries where branch_id is distinct from $1", [branchA1])).toBe(0);
  });

  test("teachers and students see no one else's membership", async () => {
    for (const person of ["teacherA1", "studentA1"]) {
      const rows = await as(person, async (db) => (await db.query("select user_id from member_directory")).rows);
      expect(rows).toEqual([{ user_id: person }]);
    }
  });

  test("the app user cannot read sign-in data or invitation secrets", async () => {
    for (const query of [
      `select * from auth."user"`,
      "select * from auth.session",
      "select * from auth.account",
      "select token_hash from invitations",
    ]) {
      await expect(count("ownerA", query)).rejects.toThrow(/permission denied/);
    }
  });

  test("the sign-in user cannot read institute data", async () => {
    const auth = new Pool({ connectionString: urls.auth });
    await expect(auth.query("select * from institutes")).rejects.toThrow(/permission denied/);
    await auth.end();
  });
});

describe("changing", () => {
  test("nobody can add a branch to an institute they do not own", async () => {
    for (const person of ["ownerB", "adminA1", "teacherA1", "outsider"]) {
      await expect(
        count(person, "insert into branches (institute_id, name, code) values ($1, 'Fake', 'FAKE')", [instituteA]),
      ).rejects.toThrow(/row-level security/);
    }
  });

  test("edits outside a person's rights change nothing", async () => {
    const renameBranch = "update branches set name = 'Changed' where id = $1";
    expect(await count("ownerB", renameBranch, [branchA1])).toBe(0);
    expect(await count("adminA2", renameBranch, [branchA1])).toBe(0);
    expect(await count("teacherA1", renameBranch, [branchA1])).toBe(0);
    expect(await count("adminA1", renameBranch, [branchA1])).toBe(1);
    expect(await count("adminA1", "update institutes set name = 'Changed' where id = $1", [instituteA])).toBe(0);
  });

  test("a branch admin cannot close a branch, but an owner can", async () => {
    const close = "update branches set is_active = false where id = $1";
    await expect(count("adminA1", close, [branchA1])).rejects.toThrow(/owner_only/);
    expect(await count("ownerA", close, [branchA1])).toBe(1);
  });

  test("nobody can add a membership or change a role directly", async () => {
    await expect(
      count("adminA1", "insert into memberships (institute_id, user_id, role) values ($1, 'adminA1', 'owner')", [instituteA]),
    ).rejects.toThrow(/permission denied/);
    await expect(count("ownerA", "update memberships set role = 'owner'")).rejects.toThrow(/permission denied/);
    await expect(count("ownerA", "update branches set institute_id = $1", [instituteB])).rejects.toThrow(/permission denied/);
  });

  test("access can be stopped only by someone above, and never your own or an owner's", async () => {
    const stop = "update memberships set status = 'suspended' where user_id = $1";
    expect(await count("adminA1", stop, ["teacherA1"])).toBe(1);
    expect(await count("adminA1", stop, ["studentA2"])).toBe(0);
    expect(await count("adminA1", stop, ["adminA1"])).toBe(0);
    expect(await count("adminA1", stop, ["ownerA"])).toBe(0);
    expect(await count("ownerA", stop, ["ownerA"])).toBe(0);
    expect(await count("ownerA", stop, ["adminA1"])).toBe(1);
    expect(await count("teacherA1", stop, ["studentA1"])).toBe(0);
    expect(await count("ownerB", stop, ["teacherA1"])).toBe(0);
  });

  test("a person whose access is stopped sees nothing of the institute", async () => {
    await addUser("leaver");
    await join("adminA1", "leaver", "teacher", instituteA, branchA1);
    expect(await count("leaver", "select * from institutes")).toBe(1);
    await as("adminA1", (db) => db.query("update memberships set status = 'suspended' where user_id = 'leaver'"), true);
    expect(await count("leaver", "select * from institutes")).toBe(0);
    expect(await count("leaver", "select * from branches")).toBe(0);
  });

  test("nothing can be deleted, and the history cannot be rewritten", async () => {
    for (const table of ["institutes", "branches", "memberships", "invitations", "audit_log"]) {
      await expect(count("ownerA", `delete from ${table}`)).rejects.toThrow(/permission denied/);
    }
    await expect(count("ownerA", "update audit_log set action = 'none'")).rejects.toThrow(/permission denied/);
    await expect(
      count("ownerA", "insert into audit_log (institute_id, action, entity_type, entity_id, changes) values ($1, 'x', 'x', $1, '{}')", [instituteA]),
    ).rejects.toThrow(/permission denied/);
  });

  test("an unverified account cannot create an institute", async () => {
    await expect(createInstitute("unverified", "nope")).rejects.toThrow(/email_not_verified/);
  });
});

describe("invitations", () => {
  const tryInvite = (from: string, role: string, instituteId: string, branchId: string, invitedBy = from) =>
    as(from, (db) => invite(db, invitedBy, "outsider", role, instituteId, branchId, randomUUID()));

  test("a branch admin can invite teachers and students to their branch only", async () => {
    await expect(tryInvite("adminA1", "teacher", instituteA, branchA1)).resolves.not.toThrow();
    await expect(tryInvite("adminA1", "branch_admin", instituteA, branchA1)).rejects.toThrow(/row-level security/);
    await expect(tryInvite("adminA1", "student", instituteA, branchA2)).rejects.toThrow(/row-level security/);
    await expect(tryInvite("teacherA1", "student", instituteA, branchA1)).rejects.toThrow(/row-level security/);
    await expect(tryInvite("ownerB", "teacher", instituteA, branchA1)).rejects.toThrow(/row-level security/);
  });

  test("an invitation cannot name another customer's branch, another sender or the owner role", async () => {
    await expect(tryInvite("ownerA", "teacher", instituteA, branchB1)).rejects.toThrow(/foreign key/);
    await expect(tryInvite("adminA1", "teacher", instituteB, branchA1)).rejects.toThrow(/foreign key/);
    await expect(tryInvite("ownerA", "teacher", instituteA, branchA1, "adminA1")).rejects.toThrow(/row-level security/);
    await expect(tryInvite("ownerA", "owner", instituteA, branchA1)).rejects.toThrow(/check constraint/);
  });

  test("an invitation works once, and only for the invited email", async () => {
    await addUser("newcomer");
    const token = randomUUID();
    await as("adminA1", (db) => invite(db, "adminA1", "newcomer", "student", instituteA, branchA1, token), true);
    await expect(accept("outsider", token)).rejects.toThrow(/invitation_wrong_person/);
    await accept("newcomer", token);
    await expect(accept("newcomer", token)).rejects.toThrow(/invitation_not_open/);
  });

  test("cancelled, expired and unknown invitations are refused", async () => {
    await expect(accept("outsider", "made-up")).rejects.toThrow(/invitation_not_open/);

    const cancelled = randomUUID();
    await as("adminA1", (db) => invite(db, "adminA1", "outsider", "student", instituteA, branchA1, cancelled), true);
    await as("adminA1", (db) => db.query("update invitations set revoked_at = now() where email = 'outsider@example.com'"), true);
    await expect(accept("outsider", cancelled)).rejects.toThrow(/invitation_not_open/);

    const expired = randomUUID();
    await as("adminA1", (db) => invite(db, "adminA1", "outsider", "student", instituteA, branchA1, expired), true);
    await owner.query("update invitations set expires_at = now() - interval '1 second' where token_hash = $1", [hash(expired)]);
    await expect(accept("outsider", expired)).rejects.toThrow(/invitation_not_open/);
    await owner.query("update invitations set revoked_at = now() where token_hash = $1", [hash(expired)]);
  });

  test("an invitation stops working when its sender loses access or the branch closes", async () => {
    await addUser("tempAdmin");
    await join("ownerA", "tempAdmin", "branch_admin", instituteA, branchA2);
    const token = randomUUID();
    await as("tempAdmin", (db) => invite(db, "tempAdmin", "outsider", "teacher", instituteA, branchA2, token), true);
    await as("ownerA", (db) => db.query("update memberships set status = 'suspended' where user_id = 'tempAdmin'"), true);
    await expect(accept("outsider", token)).rejects.toThrow(/invitation_not_open/);

    await as("ownerA", (db) => db.query("update memberships set status = 'active' where user_id = 'tempAdmin'"), true);
    await as("ownerA", (db) => db.query("update branches set is_active = false where id = $1", [branchA2]), true);
    await expect(accept("outsider", token)).rejects.toThrow(/invitation_not_open/);
    await as("ownerA", (db) => db.query("update branches set is_active = true where id = $1", [branchA2]), true);
  });
});

describe("change record", () => {
  test("stores who changed what, with old and new values and no secrets", async () => {
    await as("ownerA", (db) => db.query("update branches set phone = '12345678' where id = $1", [branchA1]), true);
    const { rows } = await owner.query("select actor_user_id, changes from audit_log where entity_id = $1 order by id desc limit 1", [branchA1]);
    expect(rows[0]).toEqual({ actor_user_id: "ownerA", changes: { phone: { from: null, to: "12345678" } } });
    const secrets = await owner.query("select 1 from audit_log where changes ? 'token_hash'");
    expect(secrets.rowCount).toBe(0);
  });
});

test("every table outside the auth schema has row-level security, and the app users cannot bypass it", async () => {
  const open = await owner.query(
    `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`,
  );
  expect(open.rows).toEqual([]);
  const roles = await owner.query(
    "select rolname from pg_roles where rolname in ('lms_app', 'lms_auth') and (rolsuper or rolbypassrls or rolcreaterole)",
  );
  expect(roles.rows).toEqual([]);
});
