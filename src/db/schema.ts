/**
 * Typed description of the tables. The SQL files in db/migrations are the source of
 * truth; tests/db/schema.test.ts fails if the two drift apart.
 */
import { sql } from "drizzle-orm";
import {
  bigint, boolean, customType, date, doublePrecision, integer, jsonb, numeric, pgEnum, pgSchema, pgTable, pgView,
  smallint, text, time as clockTime, timestamp, uuid,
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
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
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

export const twoFactor = auth.table("two_factor", {
  id: text("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: text("user_id").notNull(),
  verified: boolean("verified").notNull().default(true),
  failedVerificationCount: integer("failed_verification_count").notNull().default(0),
  lockedUntil: time("locked_until"),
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

export const memberRole = pgEnum("member_role", ["owner", "branch_admin", "teacher", "student", "team"]);
export const staffArea = pgEnum("staff_area", ["enquiries", "admissions", "fees", "teaching", "salaries"]);
export type StaffArea = (typeof staffArea.enumValues)[number];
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
  /** When the logo was last changed, or null without one. The picture has its own table and address. */
  logoAt: time("logo_at"),
  /** Everyone who works here then signs in with a password and a code. */
  staffTwoStep: boolean("staff_two_step").notNull().default(false),
  studentDevices: integer("student_devices"),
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
  gstin: text("gstin"),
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
  areas: staffArea("areas").array().notNull().default([]),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** token_hash can be written but never read back, so it is only used on insert. */
export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  email: text("email").notNull(),
  role: memberRole("role").notNull(),
  tokenHash: text("token_hash").notNull(),
  invitedBy: text("invited_by").notNull(),
  expiresAt: time("expires_at").notNull(),
  acceptedAt: time("accepted_at"),
  revokedAt: time("revoked_at"),
  areas: staffArea("areas").array().notNull().default([]),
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
  areas: staffArea("areas").array().notNull(),
}).existing();

// Courses and batches -------------------------------------------------------------

export const courses = pgTable("courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const subjects = pgTable("subjects", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  name: text("name").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const courseSubjects = pgTable("course_subjects", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  courseId: uuid("course_id").notNull(),
  subjectId: uuid("subject_id").notNull(),
  position: integer("position").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const chapters = pgTable("chapters", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  subjectId: uuid("subject_id").notNull(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const topics = pgTable("topics", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  subjectId: uuid("subject_id").notNull(),
  chapterId: uuid("chapter_id").notNull(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const batches = pgTable("batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  courseId: uuid("course_id").notNull(),
  name: text("name").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on"),
  weekdays: smallint("weekdays").array().notNull(),
  startsAt: clockTime("starts_at").notNull(),
  endsAt: clockTime("ends_at").notNull(),
  room: text("room"),
  onlineLink: text("online_link"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const batchMembers = pgTable("batch_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const topicProgress = pgTable("topic_progress", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  topicId: uuid("topic_id").notNull(),
  completedOn: date("completed_on"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const batchNotes = pgTable("batch_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  topicId: uuid("topic_id"),
  title: text("title").notNull(),
  /** A note is one of three: a link, written text, or a file in note_files. */
  url: text("url"),
  body: text("body"),
  fileName: text("file_name"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Active people of a batch, by name. Students see their teachers and themselves. */
export const batchRoster = pgView("batch_roster", {
  id: uuid("id").notNull(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  role: memberRole("role").notNull(),
  name: text("name").notNull(),
}).existing();

// Enquiries and admission ----------------------------------------------------------

export const enquirySource = pgEnum("enquiry_source", [
  "walk_in", "phone", "online_form", "qr_code", "referral", "other", "facebook", "instagram", "whatsapp",
]);
export const enquiryStatus = pgEnum("enquiry_status", ["open", "admitted", "lost"]);
export const callOutcome = pgEnum("call_outcome", ["interested", "call_later", "no_answer", "not_interested"]);
export type EnquirySource = (typeof enquirySource.enumValues)[number];
export type EnquiryStatus = (typeof enquiryStatus.enumValues)[number];
export type CallOutcome = (typeof callOutcome.enumValues)[number];

export const enquiryForms = pgTable("enquiry_forms", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  courseId: uuid("course_id"),
  name: text("name").notNull(),
  code: text("code").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const enquiries = pgTable("enquiries", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  courseId: uuid("course_id"),
  formId: uuid("form_id"),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  /** The last ten digits of the phone number, worked out by the database. */
  phoneKey: text("phone_key").generatedAlwaysAs(sql`right(regexp_replace(phone, '\\D', '', 'g'), 10)`),
  email: text("email"),
  message: text("message"),
  source: enquirySource("source").notNull(),
  status: enquiryStatus("status").notNull().default("open"),
  nextCallOn: date("next_call_on"),
  offersOk: boolean("offers_ok").notNull().default(false),
  /** The secret part of the link that stops offers. */
  stopCode: text("stop_code").notNull().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const enquiryCalls = pgTable("enquiry_calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  enquiryId: uuid("enquiry_id").notNull(),
  outcome: callOutcome("outcome").notNull(),
  note: text("note"),
  nextCallOn: date("next_call_on"),
  calledBy: text("called_by").notNull(),
  createdAt: createdAt(),
});

export const enquiryCallLog = pgView("enquiry_call_log", {
  id: uuid("id").notNull(),
  enquiryId: uuid("enquiry_id").notNull(),
  outcome: callOutcome("outcome").notNull(),
  note: text("note"),
  nextCallOn: date("next_call_on"),
  createdAt: time("created_at").notNull(),
  caller: text("caller").notNull(),
}).existing();

/** A student's place on a course. The database fills in the two numbers. */
export const admissions = pgTable("admissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  courseId: uuid("course_id").notNull(),
  batchId: uuid("batch_id"),
  enquiryId: uuid("enquiry_id"),
  membershipId: uuid("membership_id"),
  admissionNo: text("admission_no").notNull().default(""),
  number: integer("number").notNull().default(0),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  guardianName: text("guardian_name"),
  guardianPhone: text("guardian_phone"),
  emailOk: boolean("email_ok").notNull().default(true),
  whatsappOk: boolean("whatsapp_ok").notNull().default(false),
  admittedOn: date("admitted_on").notNull(),
  leftOn: date("left_on"),
  birthDate: date("birth_date"),
  /** The parent who agreed for a student under 18, and how. All three are set or none. */
  consentBy: text("consent_by"),
  consentHow: text("consent_how"),
  consentOn: date("consent_on"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Fees ------------------------------------------------------------------------------

export const paymentMethod = pgEnum("payment_method", ["cash", "upi", "card", "bank_transfer", "cheque", "online"]);
export type PaymentMethod = (typeof paymentMethod.enumValues)[number];

const paise = (name: string) => bigint(name, { mode: "number" });

/** What one admission costs. The instalments add up to the total less the discount. */
/** How much of an amount is tax. Empty when no GST was charged. */
const taxColumns = () => ({
  gstRate: numeric("gst_rate", { precision: 4, scale: 2, mode: "number" }),
  taxablePaise: paise("taxable_paise"),
  cgstPaise: paise("cgst_paise"),
  sgstPaise: paise("sgst_paise"),
  igstPaise: paise("igst_paise"),
});

export const feePlans = pgTable("fee_plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  admissionId: uuid("admission_id").notNull(),
  totalPaise: paise("total_paise").notNull(),
  discountPaise: paise("discount_paise").notNull().default(0),
  discountReason: text("discount_reason"),
  instalments: jsonb("instalments").$type<{ due_on: string; amount: number }[]>().notNull(),
  /** The first two digits of a GST number, only when the student is in another state than the branch. */
  taxState: text("tax_state"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A receipt. The database fills in the fields with a default here, and never lets them change. */
export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  admissionId: uuid("admission_id").notNull(),
  amountPaise: paise("amount_paise").notNull(),
  method: paymentMethod("method").notNull(),
  reference: text("reference"),
  paidOn: date("paid_on").notNull(),
  number: integer("number").notNull().default(0),
  receiptNo: text("receipt_no").notNull().default(""),
  studentName: text("student_name").notNull().default(""),
  courseName: text("course_name").notNull().default(""),
  balancePaise: paise("balance_paise").notNull().default(0),
  receivedBy: text("received_by").default(""),
  receivedByName: text("received_by_name").notNull().default(""),
  cancelReason: text("cancel_reason"),
  cancelledBy: text("cancelled_by"),
  cancelledAt: time("cancelled_at"),
  gstin: text("gstin"),
  legalName: text("legal_name"),
  sac: text("sac"),
  placeOfSupply: text("place_of_supply"),
  ...taxColumns(),
  createdAt: createdAt(),
});

export const refundStatus = pgEnum("refund_status", ["new", "sent", "done", "failed"]);

/** Money given back. Only database functions change it. */
export const refunds = pgTable("refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  admissionId: uuid("admission_id").notNull(),
  paymentId: uuid("payment_id"),
  onlinePaymentId: uuid("online_payment_id"),
  amountPaise: paise("amount_paise").notNull(),
  reason: text("reason").notNull(),
  lowersFees: boolean("lowers_fees").notNull(),
  refundedOn: date("refunded_on").notNull(),
  method: paymentMethod("method").notNull(),
  reference: text("reference"),
  number: integer("number").notNull(),
  refundNo: text("refund_no").notNull(),
  studentName: text("student_name").notNull(),
  ...taxColumns(),
  status: refundStatus("status").notNull(),
  providerId: text("provider_id"),
  problem: text("problem"),
  tries: integer("tries").notNull(),
  nextTryAt: time("next_try_at").notNull(),
  madeBy: text("made_by").notNull(),
  madeByName: text("made_by_name").notNull(),
  cancelReason: text("cancel_reason"),
  cancelledAt: time("cancelled_at"),
  createdAt: createdAt(),
});

export const taxSettings = pgTable("tax_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  isOn: boolean("is_on").notNull().default(false),
  legalName: text("legal_name").notNull(),
  rate: numeric("rate", { precision: 4, scale: 2, mode: "number" }).notNull().default(18),
  sac: text("sac").notNull().default("999293"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** What Inveon prints on its own invoices. There is one row. */
export const inveonDetails = pgTable("inveon_details", {
  onlyRow: boolean("only_row").primaryKey().default(true),
  legalName: text("legal_name"),
  address: text("address"),
  gstin: text("gstin"),
  rate: numeric("rate", { precision: 4, scale: 2, mode: "number" }).notNull(),
  sac: text("sac").notNull(),
  updatedAt: updatedAt(),
});

type Party = { name: string; address: string | null; gstin: string | null; sac?: string };

/** Inveon's invoice to an institute, made when a subscription is paid. */
export const subscriptionInvoices = pgTable("subscription_invoices", {
  id: uuid("id").primaryKey(),
  instituteId: uuid("institute_id").notNull(),
  number: integer("number").notNull(),
  invoiceNo: text("invoice_no").notNull(),
  invoicedOn: date("invoiced_on").notNull(),
  seller: jsonb("seller").$type<Party>().notNull(),
  buyer: jsonb("buyer").$type<Party>().notNull(),
  description: text("description").notNull(),
  amountPaise: paise("amount_paise").notNull(),
  ...taxColumns(),
  createdAt: createdAt(),
});

export const feeInstalments = pgView("fee_instalments", {
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  admissionId: uuid("admission_id").notNull(),
  position: integer("position").notNull(),
  dueOn: date("due_on").notNull(),
  amountPaise: paise("amount_paise").notNull(),
  paidPaise: paise("paid_paise").notNull(),
}).existing();

// Attendance ------------------------------------------------------------------------

export const confirmMethod = pgEnum("confirm_method", ["selfie", "fingerprint", "manual", "machine"]);
export const attendanceStatus = pgEnum("attendance_status", ["waiting", "present", "absent"]);
export const punchKind = pgEnum("punch_kind", ["in", "out"]);
export const punchStatus = pgEnum("punch_status", ["waiting", "approved", "declined"]);
export type ConfirmMethod = (typeof confirmMethod.enumValues)[number];
export type PunchKind = (typeof punchKind.enumValues)[number];

const bytes = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

/** One class of a batch on one day. The database sets the day and who opened it. */
export const classSessions = pgTable("class_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  heldOn: date("held_on").notNull().default("2000-01-01"),
  openedBy: text("opened_by").notNull().default(""),
  createdAt: createdAt(),
  closedAt: time("closed_at"),
});

/** Photos are deleted after 30 days. */
export const selfies = pgTable("selfies", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  image: bytes("image").notNull(),
  createdAt: createdAt(),
});

export const memberPhones = pgTable("member_phones", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull().default(""),
  credentialId: text("credential_id").notNull(),
  publicKey: bytes("public_key").notNull(),
  counter: bigint("counter", { mode: "number" }).notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** How someone confirmed, and what the database found unusual about it. */
const evidence = () => ({
  method: confirmMethod("method").notNull(),
  selfieId: uuid("selfie_id"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  accuracyM: integer("accuracy_m"),
  name: text("name").notNull().default(""),
  distanceM: integer("distance_m"),
  flags: text("flags").array().notNull().default([]),
  decidedBy: text("decided_by"),
  decidedAt: time("decided_at"),
});

export const attendance = pgTable("attendance", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  sessionId: uuid("session_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  status: attendanceStatus("status").notNull().default("waiting"),
  markedAt: time("marked_at").notNull().defaultNow(),
  ...evidence(),
});

export const staffPunches = pgTable("staff_punches", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  kind: punchKind("kind").notNull(),
  status: punchStatus("status").notNull().default("waiting"),
  punchedAt: time("punched_at").notNull().defaultNow(),
  day: date("day").notNull().default("2000-01-01"),
  ...evidence(),
});

/** Fingerprint machines. They know a person only by a number. */
export const machines = pgTable("machines", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  name: text("name").notNull(),
  serial: text("serial").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  lastSeenAt: time("last_seen_at"),
  createdAt: createdAt(),
});

/** Changed only through set_machine_number. */
export const machineNumbers = pgTable("machine_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  membershipId: uuid("membership_id").notNull(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  number: text("number").notNull(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export type MachineResult = "recorded" | "unknown" | "repeat" | "no_class" | "clock";
/** Written only by receive_punches. Deleted after 90 days. */
export const machinePunches = pgTable("machine_punches", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  machineId: uuid("machine_id").notNull(),
  number: text("number").notNull(),
  punchedAt: time("punched_at").notNull(),
  receivedAt: time("received_at").notNull().defaultNow(),
  result: text("result").$type<MachineResult>().notNull(),
});

// Change record --------------------------------------------------------------------

// Messages --------------------------------------------------------------------------

export const messageKind = pgEnum("message_kind", ["fee_due", "missed_class", "call_list", "test", "invitation", "subscription", "offer", "receipt", "refund", "notice"]);
export type MessageKind = (typeof messageKind.enumValues)[number];
export const messageChannel = pgEnum("message_channel", ["email", "whatsapp", "push"]);
export type MessageChannel = (typeof messageChannel.enumValues)[number];
export const messageStatus = pgEnum("message_status", ["queued", "sending", "sent", "failed"]);

export const messageSettings = pgTable("message_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  feeDays: smallint("fee_days").array().notNull().default([]),
  missedClass: boolean("missed_class").notNull().default(false),
  callList: boolean("call_list").notNull().default(false),
  receipts: boolean("receipts").notNull().default(false),
  sendAt: clockTime("send_at").notNull().default("09:00"),
  whatsappPhoneId: text("whatsapp_phone_id"),
  whatsappLanguage: text("whatsapp_language").notNull().default("en"),
  dailyOn: date("daily_on"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** The token itself can be saved but never read here. Only the sender receives it. */
export const whatsappTokens = pgTable("whatsapp_tokens", {
  instituteId: uuid("institute_id").primaryKey(),
  sealed: text("sealed").notNull(),
  updatedAt: updatedAt(),
});

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  admissionId: uuid("admission_id"),
  enquiryId: uuid("enquiry_id"),
  userId: text("user_id"),
  kind: messageKind("kind").notNull(),
  channel: messageChannel("channel").notNull(),
  recipient: text("recipient").notNull(),
  name: text("name").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  status: messageStatus("status").notNull(),
  attempts: integer("attempts").notNull(),
  nextTryAt: time("next_try_at").notNull(),
  problem: text("problem"),
  providerId: text("provider_id"),
  createdAt: createdAt(),
  sentAt: time("sent_at"),
});

/** The phones that a person's notifications go to. */
export const pushDevices = pgTable("push_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  token: text("token").notNull(),
  platform: text("platform").$type<"android" | "ios">().notNull(),
  createdAt: createdAt(),
  seenAt: time("seen_at").notNull().defaultNow(),
});

// Online payments and subscriptions ---------------------------------------------------

export const inveonStaff = pgTable("inveon_staff", {
  userId: text("user_id").primaryKey(),
  createdAt: createdAt(),
});

export const plans = pgTable("plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  studentLimit: integer("student_limit").notNull(),
  monthlyPaise: paise("monthly_paise").notNull(),
  yearlyPaise: paise("yearly_paise"),
  /** Empty for no limit. */
  branchLimit: integer("branch_limit"),
  storageGb: integer("storage_gb"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** One row: how long the free trial is, and for how many students. */
export const trialSettings = pgTable("trial_settings", {
  onlyRow: boolean("only_row").primaryKey().default(true),
  days: integer("days").notNull(),
  studentLimit: integer("student_limit").notNull(),
  updatedAt: updatedAt(),
});

/** Without a plan it is the free trial. Only database functions change it. */
export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  planId: uuid("plan_id"),
  studentLimit: integer("student_limit").notNull(),
  monthlyPaise: paise("monthly_paise").notNull(),
  until: date("until").notNull(),
  note: text("note"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** The institute's own account with the payment provider. No key means that online payment is off. */
export const paymentSettings = pgTable("payment_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  keyId: text("key_id"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** The secret can be saved but never read here. Only the payment functions receive it. */
export const paymentSecrets = pgTable("payment_secrets", {
  instituteId: uuid("institute_id").primaryKey(),
  sealed: text("sealed").notNull(),
  updatedAt: updatedAt(),
});

export const onlinePurpose = pgEnum("online_purpose", ["fee", "subscription", "course"]);
export const onlineStatus = pgEnum("online_status", ["new", "open", "paid", "closed"]);
export type OnlineStatus = (typeof onlineStatus.enumValues)[number];

/** A payment link and what became of it. Only database functions change it. */
export const onlinePayments = pgTable("online_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  purpose: onlinePurpose("purpose").notNull(),
  branchId: uuid("branch_id"),
  admissionId: uuid("admission_id"),
  planId: uuid("plan_id"),
  months: integer("months"),
  studentLimit: integer("student_limit"),
  batchId: uuid("batch_id"),
  buyerName: text("buyer_name"),
  buyerPhone: text("buyer_phone"),
  amountPaise: paise("amount_paise").notNull(),
  keyId: text("key_id"),
  status: onlineStatus("status").notNull(),
  linkId: text("link_id"),
  url: text("url"),
  expiresAt: time("expires_at").notNull(),
  nextCheckAt: time("next_check_at").notNull(),
  checkedAt: time("checked_at"),
  reference: text("reference"),
  paidAt: time("paid_at"),
  problem: text("problem"),
  sortedAt: time("sorted_at"),
  sortedBy: text("sorted_by"),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
});

/** A place in a batch that anyone can buy on the public page. */
export const courseSales = pgTable("course_sales", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  code: text("code").notNull().$defaultFn(() => crypto.randomUUID().replaceAll("-", "").slice(0, 10)),
  pricePaise: paise("price_paise").notNull(),
  details: text("details"),
  places: integer("places"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Assignments and marks ---------------------------------------------------------------

export const submissionStatus = pgEnum("submission_status", ["draft", "handed_in", "redo", "returned"]);
export type SubmissionStatus = (typeof submissionStatus.enumValues)[number];
export const fileKind = pgEnum("file_kind", ["pdf", "jpeg"]);
export type FileKind = (typeof fileKind.enumValues)[number];

export type Criterion = { name: string; marks: number };

export const assignments = pgTable("assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  topicId: uuid("topic_id"),
  name: text("name").notNull(),
  instructions: text("instructions"),
  maxMarks: integer("max_marks").notNull(),
  dueAt: time("due_at").notNull(),
  allowLate: boolean("allow_late").notNull().default(true),
  /** Shown to students. Without any, work gets one number. */
  criteria: jsonb("criteria").$type<Criterion[]>().notNull().default([]),
  /** What the assistant is sure about goes to the student without the teacher. */
  autoReturn: boolean("auto_return").notNull().default(false),
  autoReturnBy: text("auto_return_by"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Seen only by those who teach or manage the batch. */
export const assignmentGuides = pgTable("assignment_guides", {
  assignmentId: uuid("assignment_id").primaryKey(),
  batchId: uuid("batch_id").notNull(),
  guide: text("guide").notNull(),
  updatedAt: updatedAt(),
});

/** Only database functions change it. */
export const submissions = pgTable("submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  assignmentId: uuid("assignment_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull(),
  status: submissionStatus("status").notNull(),
  answer: text("answer"),
  handedInAt: time("handed_in_at"),
  isLate: boolean("is_late").notNull(),
  marks: numeric("marks", { mode: "number" }),
  feedback: text("feedback"),
  scores: numeric("scores", { mode: "number" }).array(),
  markedBy: text("marked_by"),
  markedByAi: boolean("marked_by_ai").notNull(),
  markedAt: time("marked_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Files can be large, so read the content only to send it to someone. */
export const assignmentFiles = pgTable("assignment_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  assignmentId: uuid("assignment_id").notNull(),
  submissionId: uuid("submission_id"),
  name: text("name").notNull(),
  kind: fileKind("kind").notNull(),
  size: integer("size").notNull(),
  content: bytes("content").notNull(),
  createdAt: createdAt(),
});

// Question bank, quizzes and exams ---------------------------------------------------

export const questionKind = pgEnum("question_kind", ["one", "many", "number", "written"]);
export type QuestionKind = (typeof questionKind.enumValues)[number];
export const quizMode = pgEnum("quiz_mode", ["online", "paper"]);
export type QuizMode = (typeof quizMode.enumValues)[number];

/** A picture never changes. The bank and the quizzes point to the same one. */
export const questionPictures = pgTable("question_pictures", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  content: bytes("content").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
});

/** The bank of the institute, which only its staff can read. */
export const questions = pgTable("questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  subjectId: uuid("subject_id").notNull(),
  topicId: uuid("topic_id"),
  kind: questionKind("kind").notNull(),
  body: text("body").notNull(),
  options: text("options").array().notNull().default([]),
  correct: smallint("correct").array().notNull().default([]),
  answer: numeric("answer", { mode: "number" }),
  tolerance: numeric("tolerance", { mode: "number" }).notNull().default(0),
  explanation: text("explanation"),
  pictureId: uuid("picture_id"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const quizzes = pgTable("quizzes", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  mode: quizMode("mode").notNull(),
  name: text("name").notNull(),
  instructions: text("instructions"),
  opensAt: time("opens_at").notNull(),
  closesAt: time("closes_at"),
  minutes: integer("minutes"),
  paperMarks: integer("paper_marks"),
  wrongMarks: numeric("wrong_marks", { mode: "number" }).notNull().default(0),
  shuffle: boolean("shuffle").notNull().default(true),
  /** How many of the questions each student gets, chosen at random. Empty means all. */
  draw: integer("draw"),
  autoRelease: boolean("auto_release").notNull().default(true),
  publishedAt: time("published_at"),
  releasedAt: time("released_at"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Copies of questions from the bank. Only database functions change this and the tables below. */
export const quizQuestions = pgTable("quiz_questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull(),
  quizId: uuid("quiz_id").notNull(),
  questionId: uuid("question_id").notNull(),
  position: integer("position").notNull(),
  kind: questionKind("kind").notNull(),
  body: text("body").notNull(),
  options: text("options").array().notNull(),
  marks: numeric("marks", { mode: "number" }).notNull(),
  pictureId: uuid("picture_id"),
});

/** Right answers. A student can read them only after the results are out. */
export const quizKeys = pgTable("quiz_keys", {
  quizQuestionId: uuid("quiz_question_id").primaryKey(),
  batchId: uuid("batch_id").notNull(),
  quizId: uuid("quiz_id").notNull(),
  correct: smallint("correct").array().notNull(),
  answer: numeric("answer", { mode: "number" }),
  tolerance: numeric("tolerance", { mode: "number" }).notNull(),
  explanation: text("explanation"),
});

export const attempts = pgTable("attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  quizId: uuid("quiz_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull(),
  startedAt: time("started_at").notNull(),
  endsAt: time("ends_at").notNull(),
  handedInAt: time("handed_in_at"),
  /** The questions this student got, when each one gets a different set. */
  drawn: uuid("drawn").array(),
});

export const attemptAnswers = pgTable("attempt_answers", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull(),
  quizId: uuid("quiz_id").notNull(),
  attemptId: uuid("attempt_id").notNull(),
  quizQuestionId: uuid("quiz_question_id").notNull(),
  chosen: smallint("chosen").array(),
  number: numeric("number", { mode: "number" }),
  written: text("written"),
  savedAt: time("saved_at").notNull(),
});

/** Kept apart from the answers, because students see their marks only after the results are out. */
export const answerMarks = pgTable("answer_marks", {
  answerId: uuid("answer_id").primaryKey(),
  batchId: uuid("batch_id").notNull(),
  quizId: uuid("quiz_id").notNull(),
  attemptId: uuid("attempt_id").notNull(),
  marks: numeric("marks", { mode: "number" }).notNull(),
});

export const paperResults = pgTable("paper_results", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  quizId: uuid("quiz_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull(),
  marks: numeric("marks", { mode: "number" }),
  updatedAt: updatedAt(),
});

/** A planned class, online or in the room. */
export const liveClasses = pgTable("live_classes", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  name: text("name").notNull(),
  note: text("note"),
  startsAt: time("starts_at").notNull(),
  endsAt: time("ends_at").notNull(),
  isOnline: boolean("is_online").notNull(),
  recordingLink: text("recording_link"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Only the teachers can read this. A student gets the link by joining. */
export const liveClassLinks = pgTable("live_class_links", {
  classId: uuid("class_id").primaryKey(),
  batchId: uuid("batch_id").notNull(),
  link: text("link").notNull(),
});

export const liveClassJoins = pgTable("live_class_joins", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull(),
  classId: uuid("class_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  joinedAt: time("joined_at").notNull(),
});

export const classQuestions = pgTable("class_questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull(),
  classId: uuid("class_id").notNull(),
  body: text("body").notNull(),
  askedAt: time("asked_at").notNull(),
  answer: text("answer"),
  answeredBy: text("answered_by"),
  answeredAt: time("answered_at"),
  isActive: boolean("is_active").notNull(),
});

/** Kept apart, because classmates read the question without the name. */
export const classQuestionAskers = pgTable("class_question_askers", {
  questionId: uuid("question_id").primaryKey(),
  batchId: uuid("batch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull(),
});

export const classFeedback = pgTable("class_feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull(),
  classId: uuid("class_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull(),
  stars: smallint("stars").notNull(),
  comment: text("comment"),
  givenAt: time("given_at").notNull(),
});

/** Kept with the names of the day it was given. The code opens it without signing in. */
export const certificates = pgTable("certificates", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  code: text("code").notNull(),
  number: text("number").notNull(),
  name: text("name").notNull(),
  courseName: text("course_name").notNull(),
  instituteName: text("institute_name").notNull(),
  branchName: text("branch_name").notNull(),
  issuedOn: date("issued_on").notNull(),
  issuedBy: text("issued_by").notNull(),
  cancelledAt: time("cancelled_at"),
  createdAt: createdAt(),
});

// Salaries -------------------------------------------------------------------------

export const salaryStatus = pgEnum("salary_status", ["draft", "paid", "cancelled"]);

export type PayShare = { branch_id: string; percent: number };
export type SalaryShare = PayShare & { branch: string; amount: number };
/** Less than zero for a deduction. */
export type SalaryLine = { label: string; amount: number };

/** Changed only through set_staff_pay. */
export const staffPay = pgTable("staff_pay", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  ownerOnly: boolean("owner_only").notNull(),
  monthlyPaise: paise("monthly_paise").notNull(),
  hourPaise: paise("hour_paise").notNull(),
  classPaise: paise("class_paise").notNull(),
  feePercent: numeric("fee_percent", { mode: "number" }).notNull(),
  shares: jsonb("shares").$type<PayShare[]>().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** One part of what a month is worth. `quantity` is in minutes, classes, days of leave or paise of fees. */
export type BasisItem = {
  kind: "monthly" | "leave" | "hours" | "classes" | "fees" | "pending" | "advance";
  quantity?: number; rate?: number; amount: number;
};

/** Changed only through the functions of 0021_flexible_pay.sql. Once paid, it is a slip that never changes. */
export const salaries = pgTable("salaries", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  month: date("month").notNull(),
  name: text("name").notNull(),
  role: memberRole("role").notNull(),
  ownerOnly: boolean("owner_only").notNull(),
  monthlyPaise: paise("monthly_paise").notNull(),
  basis: jsonb("basis").$type<BasisItem[]>().notNull(),
  lines: jsonb("lines").$type<SalaryLine[]>().notNull(),
  /** Not paid yet, and part of the next salary. */
  laterPaise: paise("later_paise").notNull(),
  netPaise: paise("net_paise").notNull(),
  shares: jsonb("shares").$type<SalaryShare[]>().notNull(),
  status: salaryStatus("status").notNull(),
  number: integer("number"),
  slipNo: text("slip_no"),
  paidOn: date("paid_on"),
  method: paymentMethod("method"),
  reference: text("reference"),
  paidByName: text("paid_by_name"),
  cancelReason: text("cancel_reason"),
  cancelledAt: time("cancelled_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const leaveStatus = pgEnum("leave_status", ["waiting", "paid", "unpaid", "declined", "withdrawn"]);
export type LeaveStatus = (typeof leaveStatus.enumValues)[number];

/** Changed only through ask_leave and decide_leave. */
export const leaveRequests = pgTable("leave_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  membershipId: uuid("membership_id").notNull(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  ownerOnly: boolean("owner_only").notNull(),
  fromOn: date("from_on").notNull(),
  toOn: date("to_on").notNull(),
  halfDay: boolean("half_day").notNull(),
  reason: text("reason").notNull(),
  status: leaveStatus("status").notNull(),
  decidedByName: text("decided_by_name"),
  decidedAt: time("decided_at"),
  createdAt: createdAt(),
});

/** Changed only through give_advance and cancel_advance. */
export const staffAdvances = pgTable("staff_advances", {
  id: uuid("id").primaryKey(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull(),
  ownerOnly: boolean("owner_only").notNull(),
  amountPaise: paise("amount_paise").notNull(),
  monthlyPaise: paise("monthly_paise"),
  givenOn: date("given_on").notNull(),
  method: paymentMethod("method").notNull(),
  reference: text("reference"),
  note: text("note"),
  madeByName: text("made_by_name").notNull(),
  cancelReason: text("cancel_reason"),
  cancelledAt: time("cancelled_at"),
  createdAt: createdAt(),
});

export const advanceBalances = pgView("advance_balances", {
  instituteId: uuid("institute_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  name: text("name").notNull(),
  givenPaise: paise("given_paise").notNull(),
  openPaise: paise("open_paise").notNull(),
}).existing();

/** What each branch pays of the salaries that were paid. */
export const salaryCosts = pgView("salary_costs", {
  salaryId: uuid("salary_id").notNull(),
  instituteId: uuid("institute_id").notNull(),
  name: text("name").notNull(),
  month: date("month").notNull(),
  status: salaryStatus("status").notNull(),
  paidByBranchId: uuid("paid_by_branch_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  branch: text("branch").notNull(),
  percent: numeric("percent", { mode: "number" }).notNull(),
  amountPaise: paise("amount_paise").notNull(),
}).existing();

// Offers and leads -------------------------------------------------------------------

export const offers = pgTable("offers", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  /** Empty for an offer of every branch. */
  branchId: uuid("branch_id"),
  courseId: uuid("course_id"),
  name: text("name").notNull(),
  details: text("details"),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  onForm: boolean("on_form").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const leadChannel = pgEnum("lead_channel", ["page", "whatsapp"]);
export const leadStatus = pgEnum("lead_status", ["waiting", "working", "added", "failed", "sorted"]);
export type LeadChannel = (typeof leadChannel.enumValues)[number];

export const leadHooks = pgTable("lead_hooks", {
  instituteId: uuid("institute_id").primaryKey(),
  code: text("code").notNull().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  verifyToken: text("verify_token").notNull().default(sql`replace(gen_random_uuid()::text, '-', '')`),
  createdAt: createdAt(),
});

/** The app can write the sealed secret but never read it back. */
export const leadSecrets = pgTable("lead_secrets", {
  instituteId: uuid("institute_id").primaryKey(),
  sealed: text("sealed").notNull(),
  updatedAt: updatedAt(),
});

export const leadAccounts = pgTable("lead_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  courseId: uuid("course_id"),
  channel: leadChannel("channel").notNull(),
  externalId: text("external_id").notNull(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  lastLeadAt: time("last_lead_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const leadTokens = pgTable("lead_tokens", {
  accountId: uuid("account_id").primaryKey(),
  instituteId: uuid("institute_id").notNull(),
  sealed: text("sealed").notNull(),
  updatedAt: updatedAt(),
});

export const leadEvents = pgTable("lead_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  accountId: uuid("account_id").notNull(),
  externalId: text("external_id").notNull(),
  details: jsonb("details").$type<Partial<Record<"name" | "phone" | "email" | "message", string | null>>>().notNull(),
  status: leadStatus("status").notNull(),
  attempts: integer("attempts").notNull(),
  nextTryAt: time("next_try_at").notNull(),
  problem: text("problem"),
  enquiryId: uuid("enquiry_id"),
  createdAt: createdAt(),
});

// The AI assistant ----------------------------------------------------------------------

export const checkStatus = pgEnum("check_status", ["waiting", "working", "done", "failed"]);

export const aiSettings = pgTable("ai_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  isOn: boolean("is_on").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A suggestion for the teacher. It never reaches the student by itself. */
export const workChecks = pgTable("work_checks", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  assignmentId: uuid("assignment_id").notNull(),
  submissionId: uuid("submission_id").notNull(),
  handedInAt: time("handed_in_at").notNull(),
  status: checkStatus("status").notNull(),
  attempts: integer("attempts").notNull(),
  nextTryAt: time("next_try_at").notNull(),
  marks: numeric("marks", { mode: "number" }),
  scores: numeric("scores", { mode: "number" }).array(),
  feedback: text("feedback"),
  reasons: text("reasons"),
  isSure: boolean("is_sure"),
  problem: text("problem"),
  requestedBy: text("requested_by").notNull(),
  createdAt: createdAt(),
  finishedAt: time("finished_at"),
});

/** One question as the assistant suggested it. */
export type DraftQuestion = {
  kind: QuestionKind; body: string; options: string[]; correct: number[]; answer: number | null; tolerance: number; explanation: string | null;
};

/** Changed only through database functions, apart from closing it. */
export const questionRequests = pgTable("question_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  subjectId: uuid("subject_id").notNull(),
  topicId: uuid("topic_id"),
  kinds: questionKind("kinds").array().notNull(),
  wanted: integer("wanted").notNull(),
  wishes: text("wishes"),
  status: checkStatus("status").notNull(),
  attempts: integer("attempts").notNull(),
  nextTryAt: time("next_try_at").notNull(),
  drafts: jsonb("drafts").$type<DraftQuestion[]>(),
  problem: text("problem"),
  requestedBy: text("requested_by").notNull(),
  createdAt: createdAt(),
  closedAt: time("closed_at"),
});

// Notices, holidays and files of notes --------------------------------------------------

export const noticeAudience = pgEnum("notice_audience", ["everyone", "students", "staff"]);
export type NoticeAudience = (typeof noticeAudience.enumValues)[number];

export const notices = pgTable("notices", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  /** Empty for the whole institute. */
  branchId: uuid("branch_id"),
  batchId: uuid("batch_id"),
  audience: noticeAudience("audience").notNull().default("everyone"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  byEmail: boolean("by_email").notNull().default(false),
  /** The database fills in who wrote it. */
  createdBy: text("created_by").notNull(),
  createdByName: text("created_by_name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const noticeReads = pgTable("notice_reads", {
  userId: text("user_id").notNull(),
  instituteId: uuid("institute_id").notNull(),
  readAt: time("read_at").notNull().defaultNow(),
});

export const holidays = pgTable("holidays", {
  id: uuid("id").primaryKey().defaultRandom(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  name: text("name").notNull(),
  fromOn: date("from_on").notNull(),
  toOn: date("to_on").notNull(),
  createdAt: createdAt(),
});

export const noteFiles = pgTable("note_files", {
  noteId: uuid("note_id").primaryKey(),
  instituteId: uuid("institute_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  kind: fileKind("kind").notNull(),
  size: integer("size").notNull(),
  content: bytes("content").notNull(),
});

export type EntityType =
  | "institute" | "branch" | "member" | "invitation"
  | "course" | "subject" | "course_subject" | "chapter" | "topic"
  | "batch" | "batch_member" | "topic_progress" | "batch_note"
  | "enquiry" | "enquiry_call" | "enquiry_form" | "admission"
  | "fee_plan" | "payment"
  | "class_session" | "attendance" | "staff_punch" | "member_phone"
  | "message_settings" | "export"
  | "payment_settings" | "subscription" | "support_visit"
  | "assignment" | "submission" | "quiz" | "paper_result" | "live_class" | "certificate"
  | "staff_pay" | "salary" | "offer" | "lead_account" | "ai_settings"
  | "refund" | "tax_settings" | "leave" | "advance" | "machine" | "machine_number" | "course_sale" | "holiday";

export const auditEntries = pgView("audit_entries", {
  id: bigint("id", { mode: "number" }).notNull(),
  instituteId: uuid("institute_id").notNull(),
  branchId: uuid("branch_id"),
  action: text("action").$type<"created" | "updated">().notNull(),
  entityType: text("entity_type").$type<EntityType>().notNull(),
  entityId: uuid("entity_id").notNull(),
  changes: jsonb("changes").$type<Record<string, unknown>>().notNull(),
  createdAt: time("created_at").notNull(),
  actorName: text("actor_name"),
  subject: text("subject"),
  context: text("context"),
}).existing();
