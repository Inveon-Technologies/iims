import { z } from "zod";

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
