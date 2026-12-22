import { z } from "zod";
import { manualSources } from "./enquiries";

export type FormState = {
  /** Shown above the form. */
  error?: string;
  /** Shown beside each field, by field name. */
  fields?: Record<string, string>;
  /** What was typed, so that a rejected form is not cleared. */
  values?: Record<string, string>;
  success?: string;
  link?: string;
};

export function formValues(form: FormData): Record<string, string> {
  return Object.fromEntries(
    [...form].filter((entry): entry is [string, string] => typeof entry[1] === "string" && !entry[0].startsWith("$")),
  );
}

export function invalid(error: z.ZodError, values: Record<string, string>): FormState {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message;
  return { error: "Check the highlighted fields.", fields, values };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .default("")
    .transform((value) => value || null);

const name = z.string().trim().min(2, "Enter at least 2 characters.").max(120, "Use at most 120 characters.");
const phone = optionalText(20).refine((value) => value === null || /^[+\d][\d\s-]{6,}$/.test(value), {
  message: "Enter a valid phone number.",
});
const coordinate = (limit: number, label: string) =>
  z
    .string()
    .trim()
    .default("")
    .transform((value) => (value === "" ? null : Number(value)))
    .refine((value) => value === null || Math.abs(value) <= limit, { message: `Enter a valid ${label}.` });

export const newInstituteForm = z.object({ name });

export const instituteForm = z.object({
  name,
  phone,
  email: z
    .union([z.literal(""), z.email("Enter a valid email address.")])
    .default("")
    .transform((value) => value || null),
  address: optionalText(500),
  brandColor: z.string().toLowerCase().regex(/^#[0-9a-f]{6}$/, "Choose a colour."),
  workingDays: z.array(z.coerce.number().int().min(1).max(7)).min(1, "Choose at least one day."),
});

export const branchForm = z
  .object({
    name,
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{2,12}$/, "Use 2 to 12 letters, numbers or dashes."),
    phone,
    address: optionalText(500),
    latitude: coordinate(90, "latitude"),
    longitude: coordinate(180, "longitude"),
    attendanceRadiusM: z.coerce
      .number("Enter a number of metres.")
      .int("Enter a whole number.")
      .min(20, "Use at least 20 metres.")
      .max(5000, "Use at most 5,000 metres."),
  })
  .refine((branch) => (branch.latitude === null) === (branch.longitude === null), {
    message: "Enter both latitude and longitude, or neither.",
    path: ["longitude"],
  });

export const invitationForm = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  role: z.enum(["branch_admin", "teacher", "student"], "Choose a role."),
  branchId: z.uuid("Choose a branch."),
});

const itemName = z.string().trim().min(1, "Enter a name.").max(200, "Use at most 200 characters.");
const secureLink = z.url({ protocol: /^https$/, error: "Enter a full link that starts with https://" });

export const courseForm = z.object({ name, description: optionalText(2000) });
export const subjectForm = z.object({ name });

/** Several chapters or topics at once, one per line. */
export const itemListForm = z.object({
  names: z
    .string()
    .transform((text) => text.split("\n").map((line) => line.trim()).filter(Boolean))
    .pipe(z.array(itemName).min(1, "Enter at least one name.").max(200, "Add at most 200 at a time.")),
});

export const itemForm = z.object({
  name: itemName,
  place: z.coerce.number("Enter a number.").int("Enter a whole number.").min(1, "Use 1 or more."),
});

const day = z.iso.date("Enter a date.");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/, "Enter a time.");

export const batchForm = z
  .object({
    name,
    startsOn: day,
    endsOn: z.union([z.literal(""), day]).default("").transform((value) => value || null),
    weekdays: z.array(z.coerce.number().int().min(1).max(7)).min(1, "Choose at least one day."),
    startsAt: clock,
    endsAt: clock,
    room: optionalText(120),
    onlineLink: z.union([z.literal(""), secureLink.max(500)]).default("").transform((value) => value || null),
  })
  .refine((batch) => batch.endsAt.slice(0, 5) > batch.startsAt.slice(0, 5), {
    message: "End after the start time.",
    path: ["endsAt"],
  })
  .refine((batch) => !batch.endsOn || batch.endsOn >= batch.startsOn, {
    message: "End on or after the start date.",
    path: ["endsOn"],
  });

export const newBatchForm = z.object({
  branchId: z.uuid("Choose a branch."),
  courseId: z.uuid("Choose a course."),
});

export const noteForm = z.object({
  title: z.string().trim().min(2, "Enter at least 2 characters.").max(200, "Use at most 200 characters."),
  url: secureLink.max(1000, "This link is too long."),
  topicId: z.union([z.literal(""), z.uuid()]).default("").transform((value) => value || null),
});

const requiredPhone = z
  .string()
  .trim()
  .max(20, "Use at most 20 characters.")
  .regex(/^[+\d][\d\s-]{6,}$/, "Enter a valid phone number.")
  .refine((value) => value.replace(/\D/g, "").length >= 7, "Enter a valid phone number.");
const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.union([z.literal(""), z.email("Enter a valid email address.").max(254)], "Enter a valid email address."))
  .default("")
  .transform((value) => value || null);
const optionalId = z.union([z.literal(""), z.uuid()]).default("").transform((value) => value || null);
const optionalDay = z.union([z.literal(""), day], "Enter a date.").default("").transform((value) => value || null);

/** What a visitor fills in, and what staff can correct later. */
export const enquiryForm = z.object({
  name,
  phone: requiredPhone,
  email: optionalEmail,
  courseId: optionalId,
  message: optionalText(1000),
});

export const newEnquiryForm = enquiryForm.extend({
  branchId: z.uuid("Choose a branch."),
  source: z.enum(manualSources, "Choose how they reached you."),
  nextCallOn: optionalDay,
});

export const callForm = z
  .object({
    outcome: z.enum(["interested", "call_later", "no_answer", "not_interested"], "Choose what happened."),
    note: optionalText(1000),
    nextCallOn: optionalDay,
  })
  .refine((call) => call.outcome === "not_interested" || call.nextCallOn, {
    message: "Choose when to call next.",
    path: ["nextCallOn"],
  });

export const formLinkForm = z.object({ name, branchId: z.uuid("Choose a branch."), courseId: optionalId });

export const studentForm = z.object({
  name,
  phone: requiredPhone,
  email: optionalEmail,
  guardianName: optionalText(120),
  guardianPhone: z.union([z.literal(""), requiredPhone], "Enter a valid phone number.").default("").transform((value) => value || null),
});

export const admissionForm = studentForm.extend({
  courseId: z.uuid("Choose a course."),
  batchId: optionalId,
  admittedOn: day,
});
