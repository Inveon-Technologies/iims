/**
 * Typed description of the tables. The SQL files in db/migrations are the source of
 * truth; tests/db/schema.test.ts fails if the two drift apart.
 */
import {
  bigint, boolean, doublePrecision, integer, jsonb, pgEnum, pgSchema, pgTable, pgView,
  smallint, text, timestamp, uuid,
} from "drizzle-orm/pg-core";

const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time("created_at").notNull().defaultNow();
const updatedAt = () => time("updated_at").notNull().defaultNow();

// Sign-in tables ---------------------------------------------------------------

const auth = pgSchema("auth");

export const user = auth.table("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = auth.table("session", {
  id: text("id").primaryKey(),
  expiresAt: time("expires_at").notNull(),
  token: text("token").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull(),
});

export const account = auth.table("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: time("access_token_expires_at"),
  refreshTokenExpiresAt: time("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const verification = auth.table("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: time("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const rateLimit = auth.table("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// Institutes and people ----------------------------------------------------------

export const memberRole = pgEnum("member_role", ["owner", "branch_admin", "teacher", "student"]);
export const memberStatus = pgEnum("member_status", ["active", "suspended"]);
export type MemberRole = (typeof memberRole.enumValues)[number];

export const institutes = pgTable("institutes", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  brandColor: text("brand_color").notNull(),
  timezone: text("timezone").notNull(),
  workingDays: smallint("working_days").array().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const branches = pgTable("branches", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  phone: text("phone"),
  address: text("address"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  attendanceRadiusM: integer("attendance_radius_m").notNull().default(100),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberships = pgTable("memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  userId: text("user_id").notNull(),
  role: memberRole("role").notNull(),
  status: memberStatus("status").notNull().default("active"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** token_hash can be written but never read back, so it is only used on insert. */
export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  email: text("email").notNull(),
  role: memberRole("role").notNull(),
  tokenHash: text("token_hash").notNull(),
  invitedBy: text("invited_by").notNull(),
  expiresAt: time("expires_at").notNull(),
  acceptedAt: time("accepted_at"),
  revokedAt: time("revoked_at"),
  createdAt: createdAt(),
});

export const memberDirectory = pgView("member_directory", {
  id: uuid("id").notNull(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  userId: text("user_id").notNull(),
  role: memberRole("role").notNull(),
  status: memberStatus("status").notNull(),
  createdAt: time("created_at").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
}).existing();

export const auditEntries = pgView("audit_entries", {
  id: bigint("id", { mode: "number" }).notNull(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  action: text("action").$type<"created" | "updated">().notNull(),
  entityType: text("entity_type").$type<"institute" | "branch" | "member" | "invitation">().notNull(),
  entityId: uuid("entity_id").notNull(),
  changes: jsonb("changes").$type<Record<string, unknown>>().notNull(),
  createdAt: time("created_at").notNull(),
  actorName: text("actor_name"),
  subject: text("subject"),
}).existing();
