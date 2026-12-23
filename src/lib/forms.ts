import { z } from "zod";
import { staffArea } from "@/db/schema";
import { manualSources } from "./enquiries";
import { MAX_CRITERIA } from "./file-limits";
import { formatMoney, parseMoney, staffMethods } from "./money";
import { states } from "./tax";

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

export const areaList = z.array(z.enum(staffArea.enumValues, "Choose from the list."));

export const invitationForm = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  role: z.enum(["branch_admin", "teacher", "student", "team"], "Choose a role."),
  // Empty for a team member who works for all branches.
  branchId: z.union([z.literal("").transform(() => null), z.uuid("Choose a branch.")]),
  areas: areaList,
}).superRefine((form, context) => {
  if (form.role === "team" && form.areas.length === 0) context.addIssue({ code: "custom", path: ["areas"], message: "Choose at least one." });
  if (form.role !== "team" && !form.branchId) context.addIssue({ code: "custom", path: ["branchId"], message: "Choose a branch." });
}).transform((form) => (form.role === "team" ? form : { ...form, areas: [] }));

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
  url: z.union([z.literal("").transform(() => null), secureLink.max(1000, "This link is too long.")]).default(null),
  body: optionalText(20_000).refine((text) => text === null || text.length > 1, "Enter at least 2 characters."),
  topicId: z.union([z.literal(""), z.uuid()]).default("").transform((value) => value || null),
}).superRefine((note, context) => {
  if (!note.url && !note.body) context.addIssue({ code: "custom", path: ["url"], message: "Add a link or write the note below." });
  if (note.url && note.body) context.addIssue({ code: "custom", path: ["url"], message: "Use a link or text, not both. A link can also stand in the text." });
});

const emptyId = z.union([z.literal("").transform(() => null), z.uuid("Choose from the list.")]);

export const noticeForm = z.object({
  title: z.string().trim().min(2, "Enter at least 2 characters.").max(150, "Use at most 150 characters."),
  body: z.string().trim().min(2, "Enter at least 2 characters.").max(4000, "Use at most 4,000 characters."),
  // "all", or the kind and id of one branch or batch.
  place: z.string().regex(/^(all|(branch|batch):[0-9a-f-]{36})$/, "Choose who gets it."),
  audience: z.enum(["everyone", "students", "staff"], "Choose who gets it."),
  byEmail: z.literal("on").optional().transform(Boolean),
});

export const holidayForm = z
  .object({
    name: z.string().trim().min(2, "Enter at least 2 characters.").max(100, "Use at most 100 characters."),
    fromOn: day,
    toOn: z.union([z.literal(""), day]).default(""),
    branchId: emptyId.default(null),
  })
  .transform((form) => ({ ...form, toOn: form.toOn || form.fromOn }))
  .refine(({ fromOn, toOn }) => toOn >= fromOn, { message: "The last day is before the first.", path: ["toOn"] })
  .refine(({ fromOn, toOn }) => Date.parse(toOn) - Date.parse(fromOn) <= 120 * 86_400_000, { message: "Use at most 120 days.", path: ["toOn"] });

export const copyCourseForm = z.object({ name, separate: z.literal("on").optional().transform(Boolean) });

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
  offersOk: z.literal("on").optional().transform(Boolean),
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

const ticked = z.literal("on").optional().transform(Boolean);

export const studentForm = z.object({
  name,
  phone: requiredPhone,
  email: optionalEmail,
  guardianName: optionalText(120),
  guardianPhone: z.union([z.literal(""), requiredPhone], "Enter a valid phone number.").default("").transform((value) => value || null),
  emailOk: ticked,
  whatsappOk: ticked,
  birthDate: optionalDay.refine((date) => date === null || (date >= "1900-01-01" && date <= new Date().toISOString().slice(0, 10)), "Enter a date of birth."),
  consentBy: optionalText(120),
  consentHow: optionalText(200),
  consentOn: optionalDay,
}).superRefine((student, context) => {
  const parts = ["consentBy", "consentHow", "consentOn"] as const;
  if (parts.every((part) => student[part] === null)) return;
  for (const part of parts) if (student[part] === null) context.addIssue({ code: "custom", path: [part], message: "Fill in all three, or none." });
});

export const safetyForm = z.object({
  staffTwoStep: ticked,
  studentDevices: z.union([z.literal("").transform(() => null), z.coerce.number("Enter a number.").int("Enter a whole number.").min(1, "Use 1 or more.").max(10, "Use at most 10.")]).default(null),
});

/** Days from the due date on which a fee reminder can go out. */
export const feeDayChoices = [
  { day: -7, label: "7 days before" },
  { day: -3, label: "3 days before" },
  { day: 0, label: "On the due date" },
  { day: 3, label: "3 days after" },
  { day: 7, label: "7 days after" },
  { day: 15, label: "15 days after" },
];

export const reminderForm = z.object({
  feeDays: z.array(z.coerce.number().refine((value) => feeDayChoices.some(({ day }) => day === value))),
  missedClass: ticked,
  callList: ticked,
  receipts: ticked,
  sendAt: clock.refine((value) => value >= "08:00" && value.slice(0, 5) <= "20:00", "Choose a time from 8 am to 8 pm."),
});

export const whatsappForm = z.object({
  phoneId: z.string().trim().regex(/^\d{5,30}$/, "Enter the number's ID, which has only digits. It is not the phone number."),
  language: z.string().trim().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "Enter a code such as en, en_US or hi."),
  token: z.string().trim().max(1000, "This token is too long.").default(""),
});

export const testPhoneForm = z.object({ phone: requiredPhone });

export const admissionForm = studentForm.safeExtend({
  courseId: z.uuid("Choose a course."),
  batchId: optionalId,
  admittedOn: day,
});

const rupees = z
  .string("Enter an amount in rupees.")
  .refine((value) => parseMoney(value) !== null, "Enter an amount in rupees.")
  .transform((value) => parseMoney(value)!);

/** The instalments arrive as two lists, one of dates and one of amounts. */
export const feePlanForm = z
  .object({
    total: rupees.refine((value) => value > 0, "Enter more than zero."),
    discount: z.string().default("").transform((value) => value.trim() || "0").pipe(rupees),
    discountReason: optionalText(200),
    dueOn: z.array(z.string()),
    amount: z.array(z.string()),
    // Only asked for when the institute charges GST.
    taxState: z.union([z.literal("").transform(() => null), z.string().refine((code) => code in states, "Choose a state.")]).optional(),
  })
  .transform((plan, context) => {
    const problem = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    const net = plan.total - plan.discount;
    if (net < 0) problem("discount", "The discount is more than the fees.");
    if (plan.discount > 0 && (plan.discountReason?.length ?? 0) < 2) problem("discountReason", "Say why there is a discount.");
    const instalments = plan.dueOn.map((due_on, index) => ({ due_on, amount: parseMoney(plan.amount[index] ?? "") ?? 0 }));
    if (instalments.length > 36) problem("instalments", "Use at most 36 instalments.");
    else if (instalments.some((item) => item.amount === 0 || !day.safeParse(item.due_on).success)) {
      problem("instalments", "Give every instalment a date and an amount.");
    } else if (instalments.some((item, index) => index > 0 && item.due_on <= instalments[index - 1].due_on)) {
      problem("instalments", "Put the instalments in date order, one per day.");
    } else if (net >= 0 && instalments.reduce((sum, item) => sum + item.amount, 0) !== net) {
      problem("instalments", `The instalments must add up to ${formatMoney(net)}.`);
    }
    return {
      totalPaise: plan.total,
      discountPaise: plan.discount,
      discountReason: plan.discount > 0 ? plan.discountReason : null,
      instalments,
      taxState: plan.taxState,
    };
  });

export const paymentForm = z
  .object({
    amount: rupees.refine((value) => value > 0, "Enter more than zero."),
    method: z.enum(staffMethods, "Choose how it was paid."),
    reference: optionalText(100),
    paidOn: day,
  })
  .refine((payment) => payment.method === "cash" || payment.reference, {
    message: "Enter the reference or cheque number.",
    path: ["reference"],
  });

export const cancelForm = z.object({
  reason: z.string().trim().min(2, "Say why.").max(200, "Use at most 200 characters."),
});

const payWay = z.enum(staffMethods, "Choose how it was paid.");

export const refundForm = z
  .object({
    amount: rupees.refine((value) => value > 0, "Enter more than zero."),
    way: z.enum(["online", "self"]).default("self"),
    method: payWay.default("cash"),
    reference: optionalText(100),
    refundedOn: z.union([z.literal(""), day], "Enter a date.").default(""),
    reason: z.string().trim().min(2, "Say why.").max(200, "Use at most 200 characters."),
    fees: z.enum(["less", "same"], "Choose what happens to the fees."),
  })
  .superRefine((refund, context) => {
    if (refund.way === "online") return;
    if (!refund.refundedOn) context.addIssue({ code: "custom", path: ["refundedOn"], message: "Enter a date." });
    if (refund.method !== "cash" && !refund.reference) context.addIssue({ code: "custom", path: ["reference"], message: "Enter the reference or cheque number." });
  });

export const sortRefundForm = z
  .object({ method: payWay, reference: optionalText(100) })
  .refine((refund) => refund.method === "cash" || refund.reference, { message: "Enter the reference or cheque number.", path: ["reference"] });

const gstin = z
  .string()
  .default("")
  .transform((value) => value.replace(/\s/g, "").toUpperCase())
  .refine((value) => value === "" || (/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(value) && value.slice(0, 2) in states), "Enter the 15 letters and digits of the GST number.")
  .transform((value) => value || null);
const taxRate = z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a percentage.").transform(Number).refine((rate) => rate > 0 && rate <= 40, "Enter a percentage up to 40.");
const sac = z.string().trim().regex(/^\d{4,8}$/, "Enter 4 to 8 digits.");
const legalName = z.string().trim().min(2, "Enter at least 2 characters.").max(200, "Use at most 200 characters.");

/** The GST number of each branch arrives as gstin_ and the id of the branch. */
export const taxForm = z
  .object({ isOn: ticked, legalName, rate: taxRate, sac })
  .loose()
  .transform(({ isOn, legalName, rate, sac, ...rest }, context) => {
    const numbers: { branchId: string; gstin: string | null }[] = [];
    for (const [key, value] of Object.entries(rest)) {
      if (!key.startsWith("gstin_")) continue;
      const parsed = gstin.safeParse(value);
      if (parsed.success) numbers.push({ branchId: key.slice(6), gstin: parsed.data });
      else context.addIssue({ code: "custom", path: [key], message: parsed.error.issues[0].message });
    }
    if (isOn && !numbers.some((branch) => branch.gstin)) {
      context.addIssue({ code: "custom", path: ["isOn"], message: "Enter the GST number of at least one branch first." });
    }
    return { settings: { isOn, legalName, rate, sac }, numbers };
  });

export const inveonForm = z.object({ legalName, address: optionalText(500), gstin, rate: taxRate, sac });

const percent = z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a percentage.").transform(Number);

/** The percentages arrive as share_ and the id of each branch. Empty ones are left out. */
const orNone = z.string().default("").transform((value) => value.trim() || "0");
const payRate = orNone.pipe(rupees).refine((value) => value <= 100_000_000, "This is too much.");

export const payForm = z
  .object({
    monthly: orNone.pipe(rupees),
    hour: payRate,
    class: payRate,
    fees: orNone.pipe(percent).refine((value) => value <= 100, "Enter at most 100."),
  })
  .loose()
  .transform(({ monthly, hour, class: perClass, fees, ...rest }, context) => {
    const shares: { branch_id: string; percent: number }[] = [];
    for (const [key, value] of Object.entries(rest)) {
      if (!key.startsWith("share_") || String(value).trim() === "") continue;
      const parsed = percent.safeParse(value);
      if (!parsed.success) context.addIssue({ code: "custom", path: [key], message: "Enter a percentage." });
      else if (parsed.data > 0) shares.push({ branch_id: key.slice(6), percent: parsed.data });
    }
    // Counted in hundredths, because 66.67 and 33.33 do not add up exactly as decimals.
    if (shares.reduce((sum, share) => sum + Math.round(share.percent * 100), 0) !== 10_000) {
      context.addIssue({ code: "custom", path: ["shares"], message: "The percentages must add up to 100." });
    }
    return { monthly, hour, perClass, fees, shares };
  });

export const offerForm = z
  .object({ name, details: optionalText(1000), startsOn: day, endsOn: day, onForm: ticked })
  .refine((offer) => offer.endsOn >= offer.startsOn, { message: "End on or after the start date.", path: ["endsOn"] });

export const newOfferForm = z.object({ branchId: optionalId, courseId: optionalId });

const metaId = (what: string) => z.string().trim().regex(/^\d{5,30}$/, `Enter the ${what}, which has only digits.`);
const accessToken = z.string().trim().min(20, "Paste the whole access token.").max(1000, "This token is too long.");
const leadPlace = { branchId: z.uuid("Choose a branch."), courseId: optionalId };

export const appSecretForm = z.object({
  secret: z.string().trim().regex(/^[0-9a-f]{32}$/i, "Copy the app secret from Meta. It has 32 letters and digits."),
});
export const leadPageForm = z.object({ pageId: metaId("page ID"), token: accessToken, ...leadPlace });
export const leadNumberForm = z.object({ phoneId: metaId("phone number ID"), accountId: metaId("account ID"), token: accessToken, name, ...leadPlace });
export const leadPlaceForm = z.object(leadPlace);

/** What is added to a salary or taken away. It arrives as three lists. Empty rows are left out. */
export const salaryLinesForm = z
  .object({ kind: z.array(z.string()), label: z.array(z.string()), amount: z.array(z.string()) })
  .transform(({ kind, label, amount }, context) => {
    const lines = label
      .map((text, index) => ({ text: text.trim(), typed: (amount[index] ?? "").trim(), sign: kind[index] === "deduct" ? -1 : 1 }))
      .filter(({ text, typed }) => text || typed)
      .map(({ text, typed, sign }) => ({ label: text, amount: sign * (parseMoney(typed) ?? 0) }));
    if (lines.length > 12) context.addIssue({ code: "custom", path: ["lines"], message: "Use at most 12 lines." });
    else if (lines.some((line) => line.label.length < 2 || line.label.length > 80 || !line.amount)) {
      context.addIssue({ code: "custom", path: ["lines"], message: "Give every line a name and an amount." });
    }
    return lines;
  });

export const paySalaryForm = z
  .object({ now: rupees, method: z.enum(staffMethods, "Choose how it was paid."), reference: optionalText(100), paidOn: day })
  .refine((payment) => payment.method === "cash" || payment.reference, {
    message: "Enter the reference or cheque number.",
    path: ["reference"],
  });

export const advanceForm = z
  .object({
    membershipId: z.uuid("Choose a person."),
    amount: rupees.refine((value) => value > 0, "Enter more than zero."),
    monthly: z.union([z.literal("").transform(() => null), rupees.refine((value) => value > 0, "Enter more than zero.")]).default(null),
    givenOn: day,
    method: payWay,
    reference: optionalText(100),
    note: optionalText(200),
  })
  .refine((advance) => advance.method === "cash" || advance.reference, { message: "Enter the reference or cheque number.", path: ["reference"] });

export const leaveForm = z
  .object({ fromOn: day, toOn: optionalDay, halfDay: ticked, reason: z.string().trim().min(2, "Say why.").max(500, "Use at most 500 characters.") })
  .transform((leave) => ({ ...leave, toOn: leave.toOn ?? leave.fromOn }))
  .superRefine((leave, context) => {
    if (leave.toOn < leave.fromOn) context.addIssue({ code: "custom", path: ["toOn"], message: "End on or after the first day." });
    else if (Date.parse(leave.toOn) - Date.parse(leave.fromOn) > 180 * 86_400_000) context.addIssue({ code: "custom", path: ["toOn"], message: "Ask for at most 180 days at once." });
    if (leave.halfDay && leave.toOn !== leave.fromOn) context.addIssue({ code: "custom", path: ["toOn"], message: "Half a day is only for one day." });
  });

export const courseSaleForm = z.object({
  price: rupees.refine((value) => value >= 100, "Enter at least ₹1.").refine((value) => value <= 50_000_000, "Razorpay takes at most ₹5,00,000 at once."),
  places: z.string().trim().refine((value) => /^\d{0,6}$/.test(value) && value !== "0", "Enter a whole number, or leave it empty.")
    .transform((value) => (value ? Number(value) : null)).refine((value) => value === null || value <= 100_000, "Enter at most 1,00,000."),
  details: z.string().trim().max(3000, "Use at most 3000 characters.").transform((value) => value || null),
});

export const buyCourseForm = z.object({
  name: z.string().trim().min(2, "Enter the name of the student.").max(120, "Use at most 120 letters."),
  phone: enquiryForm.shape.phone,
  agree: z.literal("on", "Tick this to go on."),
});

export const machineForm = z.object({
  branchId: z.uuid("Choose a branch."),
  name: z.string().trim().min(2, "Enter at least 2 letters.").max(60, "Use at most 60 letters."),
  serial: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{5,40}$/, "Copy the serial number from the machine. It has letters and digits only."),
});

export const machineNumberForm = z.object({
  membershipId: z.uuid("Choose a person."),
  // Machines show 7 as 00007 on some screens.
  number: z.string().trim().regex(/^0*[A-Za-z1-9][A-Za-z0-9]{0,23}$/, "Enter the number the machine shows for this person."),
});

export const punchForm = z.object({
  membershipId: z.uuid("Choose a person."),
  kind: z.enum(["in", "out"], "Choose start or finish."),
  day,
  time: clock,
});

export const gatewayForm = z.object({
  keyId: z.string().trim().regex(/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/, "Copy the key ID from Razorpay. It starts with rzp_live_."),
  secret: z.string().trim().max(200, "This is too long for a key secret.").default(""),
});

const students = z.coerce.number("Enter a number.").int("Enter a whole number.").min(1, "Enter at least 1.").max(1_000_000, "This is too many.");
const price = rupees.refine((value) => value >= 100, "Enter at least ₹1.");

export const planForm = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(60, "Use at most 60 characters."),
  studentLimit: students,
  monthlyPaise: price,
  yearlyPaise: z.union([z.literal("").transform(() => null), price]).default(null),
  branchLimit: z.union([z.literal("").transform(() => null), students.max(10_000, "This is too many.")]).default(null),
  storageGb: z.union([z.literal("").transform(() => null), students.max(100_000, "This is too much.")]).default(null),
});

export const trialForm = z.object({
  days: z.coerce.number("Enter a number.").int("Enter a whole number.").min(1, "Enter at least 1.").max(365, "Use at most 365 days."),
  studentLimit: students,
});

export const subscriptionForm = z.object({
  planId: z.union([z.literal("").transform(() => null), z.uuid("Choose a plan.")]),
  studentLimit: students,
  until: day,
  note: optionalText(200),
});

/** Criteria arrive as criterion1 and points1, criterion2 and points2, and so on. */
export const assignmentForm = z
  .object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(200, "Use at most 200 characters."),
  topicId: optionalId,
  instructions: optionalText(5000),
  guide: optionalText(5000),
  maxMarks: z.coerce.number("Enter a number.").int("Enter a whole number.").min(1, "Enter at least 1.").max(1000, "Use at most 1,000."),
  dueDay: day,
  dueTime: clock,
  allowLate: ticked,
  autoReturn: ticked,
})
  .loose()
  .transform(({ name, topicId, instructions, guide, maxMarks, dueDay, dueTime, allowLate, autoReturn, ...rest }, context) => {
    const criteria: { name: string; marks: number }[] = [];
    for (let place = 1; place <= MAX_CRITERIA; place++) {
      const text = String(rest[`criterion${place}`] ?? "").trim();
      const points = String(rest[`points${place}`] ?? "").trim();
      if (!text && !points) continue;
      if (!text || text.length > 200) context.addIssue({ code: "custom", path: [`criterion${place}`], message: "Name this in at most 200 characters." });
      if (!/^\d{1,4}$/.test(points) || Number(points) < 1) context.addIssue({ code: "custom", path: [`points${place}`], message: "Enter a whole number." });
      criteria.push({ name: text, marks: Number(points) });
    }
    const total = criteria.reduce((sum, criterion) => sum + criterion.marks, 0);
    if (total > 1000) context.addIssue({ code: "custom", path: ["criteria"], message: "Use at most 1,000 marks together." });
    return { name, topicId, instructions, guide, maxMarks: criteria.length > 0 ? total : maxMarks, dueDay, dueTime, allowLate, autoReturn, criteria };
  });

const feedback = optionalText(2000);

const givenPoints = z.string().trim().regex(/^\d{1,4}(\.\d{1,2})?$/, "Enter the marks as a number.").transform(Number);

export const markForm = z.object({ marks: givenPoints, feedback });

/** Marks for each criterion, as score1, score2 and so on. */
export const scoresForm = (count: number) =>
  z.object({ feedback, ...Object.fromEntries(Array.from({ length: count }, (_, index) => [`score${index + 1}`, givenPoints])) }).transform((form) => {
    const values = form as Record<string, unknown>;
    return { feedback: form.feedback, scores: Array.from({ length: count }, (_, index) => values[`score${index + 1}`] as number) };
  });

export const redoForm = z.object({ feedback: feedback.refine((text) => text !== null, "Say what to change.") });

export const answerForm = z.object({ answer: optionalText(5000) });

const decimal = z.string().trim().regex(/^-?\d{1,12}(\.\d{1,6})?$/, "Enter a number.").transform(Number);
const emptyAs = <T>(value: T) => z.literal("").transform(() => value);
const place = z
  .string("Choose a subject.")
  .regex(/^[0-9a-f-]{36}(\/[0-9a-f-]{36})?$/, "Choose a subject.")
  .transform((value) => {
    const [subjectId, topicId = null] = value.split("/");
    return { subjectId, topicId };
  });
const questionKinds = ["one", "many", "number", "written"] as const;

/** The options arrive as option1 and right1, option2 and right2, and so on. Empty ones are left out. */
export const questionForm = z
  .object({
    kind: z.enum(questionKinds, "Choose a kind."),
    // A subject, or a subject and one of its topics.
    place,
    pictureId: z.union([emptyAs(null), z.uuid()]).default(null),
    body: z.string().trim().min(2, "Write the question.").max(2000, "Use at most 2000 characters."),
    explanation: optionalText(2000),
    answer: z.union([emptyAs(null), decimal], "Enter a number.").default(null),
    tolerance: z.union([emptyAs(0), decimal.refine((value) => value >= 0)], "Enter zero or more.").default(0),
  })
  .loose()
  .transform(({ kind, place, pictureId, body, explanation, answer, tolerance, ...rest }, context) => {
    const base = { kind, ...place, pictureId, body, explanation, options: [] as string[], correct: [] as number[], answer: null as number | null, tolerance: 0 };
    const problem = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    if (kind === "number") {
      if (answer === null) problem("answer", "Enter the right answer.");
      return { ...base, answer, tolerance };
    }
    if (kind === "written") return base;
    for (let place = 1; place <= 8; place++) {
      const text = String(rest[`option${place}`] ?? "").trim();
      const isRight = rest[`right${place}`] === "on";
      if (!text && isRight) problem(`option${place}`, "Write this option, or take the tick away.");
      if (!text) continue;
      if (text.length > 500) problem(`option${place}`, "Use at most 500 characters.");
      base.options.push(text);
      if (isRight) base.correct.push(base.options.length);
    }
    if (base.options.length < 2) problem("option2", "Write at least two options.");
    else if (base.correct.length === 0) problem("option1", "Tick the right answer.");
    else if (kind === "one" && base.correct.length > 1) problem("option1", "Tick only one, or choose several right answers above.");
    return base;
  });

/** What the assistant shall write. */
export const draftForm = z
  .object({
    place,
    wanted: z.coerce.number("Enter a number.").int().min(1, "Enter at least 1.").max(20, "Ask for at most 20 at once."),
    wishes: optionalText(5000),
  })
  .loose()
  .transform(({ place, wanted, wishes, ...rest }, context) => {
    const kinds = questionKinds.filter((kind) => rest[`kind_${kind}`] === "on");
    if (kinds.length === 0) context.addIssue({ code: "custom", path: ["kinds"], message: "Tick at least one kind of question." });
    return { ...place, wanted, wishes, kinds };
  });

const quizName = z.string().trim().min(2, "Enter at least 2 characters.").max(200, "Use at most 200 characters.");

export const quizForm = z
  .object({
    name: quizName,
    instructions: optionalText(5000),
    openDay: day, openTime: clock, closeDay: day, closeTime: clock,
    minutes: z.union([emptyAs(null), z.coerce.number().int().min(1).max(600)], "Use 1 to 600 minutes, or leave it empty.").default(null),
    wrongMarks: z.union([emptyAs(0), decimal.refine((value) => value >= 0 && value <= 100)], "Use a number from 0 to 100.").default(0),
    draw: z.union([emptyAs(null), z.coerce.number().int().min(1).max(200)], "Use 1 to 200, or leave it empty.").default(null),
    shuffle: ticked,
    autoRelease: ticked,
  })
  .refine((quiz) => `${quiz.closeDay} ${quiz.closeTime.slice(0, 5)}` > `${quiz.openDay} ${quiz.openTime.slice(0, 5)}`, {
    message: "Close after the opening time.", path: ["closeDay"],
  });

export const examForm = z.object({
  name: quizName,
  instructions: optionalText(5000),
  openDay: day, openTime: clock,
  paperMarks: z.coerce.number("Enter a number.").int("Enter a whole number.").min(1, "Enter at least 1.").max(1000, "Use at most 1,000."),
});

export const questionMarks = decimal.refine((value) => value > 0 && value <= 100, "Use a number up to 100.");
export const randomForm = z.object({
  place, marks: questionMarks, count: z.coerce.number("Enter a number.").int("Enter a whole number.").min(1, "Enter at least 1.").max(200, "Use at most 200."),
});
export const givenMarks = decimal.refine((value) => value >= 0, "Enter zero or more.");

const link = z
  .string()
  .trim()
  .max(2000, "This link is too long.")
  .refine((value) => value === "" || (value.startsWith("https://") && URL.canParse(value)), "Paste a link that starts with https://.")
  .default("")
  .transform((value) => value || null);

export const liveClassForm = z
  .object({
    name: z.string().trim().min(2, "Enter at least 2 characters.").max(200, "Use at most 200 characters."),
    note: optionalText(2000),
    day, startTime: clock, endTime: clock,
    isOnline: ticked,
    link,
    recordingLink: link,
    weeks: z.coerce.number().int().min(1).max(26, "Use 1 to 26 weeks.").default(1),
  })
  .refine((lesson) => lesson.endTime.slice(0, 5) > lesson.startTime.slice(0, 5), { message: "End after the start.", path: ["endTime"] })
  .refine((lesson) => !lesson.isOnline || lesson.link, { message: "Paste the link of the online class.", path: ["link"] });

export const classQuestionForm = z.object({
  body: z.string().trim().min(2, "Write your question.").max(2000, "Use at most 2000 characters."),
});
export const classAnswerForm = z.object({
  answer: z.string().trim().min(1, "Write an answer.").max(5000, "Use at most 5000 characters."),
});
export const classFeedbackForm = z.object({
  stars: z.coerce.number("Choose 1 to 5.").int().min(1, "Choose 1 to 5.").max(5, "Choose 1 to 5."),
  comment: optionalText(2000),
});
