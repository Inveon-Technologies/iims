import type { CallOutcome, EntityType, LeaveStatus, MemberRole, StaffArea } from "@/db/schema";
import { outcomeLabels } from "./enquiries";
import { formatDay } from "./dates";
import { formatMoney } from "./money";
import { areaLabels, roleLabels } from "./roles";
import { leaveLabels, payInWords } from "./salaries";

type Entry = {
  action: "created" | "updated";
  entityType: EntityType;
  changes: Record<string, unknown>;
  subject: string | null;
  context?: string | null;
};

const fieldLabels: Record<string, string> = {
  name: "name",
  code: "code",
  phone: "phone",
  email: "email",
  address: "address",
  latitude: "location",
  longitude: "location",
  attendance_radius_m: "attendance distance",
  brand_color: "colour",
  timezone: "time zone",
  working_days: "working days",
  logo_at: "logo",
  gstin: "GST number",
  description: "description",
  position: "place in the list",
  starts_on: "start date",
  ends_on: "end date",
  weekdays: "days",
  starts_at: "times",
  ends_at: "times",
  room: "room",
  online_link: "online link",
  message: "message",
  course_id: "course",
  next_call_on: "next call date",
  guardian_name: "parent's name",
  guardian_phone: "parent's phone",
  email_ok: "choice about emails",
  whatsapp_ok: "choice about WhatsApp messages",
  topic_id: "topic",
  instructions: "instructions",
  max_marks: "highest marks",
  criteria: "marks by criteria",
  auto_return: "marking by the AI assistant",
  due_at: "deadline",
  allow_late: "rule about late work",
  opens_at: "start",
  recording_link: "recording",
  is_online: "place",
  closes_at: "end",
  minutes: "time limit",
  paper_marks: "highest marks",
  wrong_marks: "marks for wrong answers",
  shuffle: "order of questions",
  draw: "questions for each student",
  auto_release: "rule about results",
  offers_ok: "choice about offers",
  details: "details",
  on_form: "place on the form",
  birth_date: "date of birth",
  consent_by: "parent's consent",
  consent_how: "parent's consent",
  consent_on: "parent's consent",
  staff_two_step: "sign-in rules",
  student_devices: "sign-in rules",
};

const feeLabels: Record<string, string> = {
  total_paise: "total fees",
  discount_paise: "discount",
  discount_reason: "discount",
  instalments: "instalments",
  tax_state: "state for GST",
};

const newValue = (change: unknown) => (change as { to?: unknown } | undefined)?.to;
const roleName = (role: unknown) => (roleLabels[role as MemberRole] ?? "member").toLowerCase();

const readPay = (from: Record<string, unknown>) => ({
  monthlyPaise: Number(from.monthly_paise ?? 0), hourPaise: Number(from.hour_paise ?? 0),
  classPaise: Number(from.class_paise ?? 0), feePercent: Number(from.fee_percent ?? 0),
});

/** Turns one stored change into words that follow the person's name. */
export function describeChange({ action, entityType, changes, subject, context }: Entry): string {
  if (action === "created") {
    switch (entityType) {
      case "institute":
        return "created the institute.";
      case "branch":
        return `added the branch ${changes.name}.`;
      case "member":
        return `joined as ${roleName(changes.role)}.`;
      case "invitation":
        return `invited ${changes.email} as ${roleName(changes.role)}.`;
      case "course":
      case "subject":
      case "batch":
        return `added the ${entityType} ${changes.name}.`;
      case "course_subject":
        return `added ${subject} to the course ${context}.`;
      case "chapter":
      case "topic":
        return `added the ${entityType} ${changes.name} to ${context}.`;
      case "batch_member":
        return `added ${subject} to the batch ${context}.`;
      case "topic_progress":
        return `completed ${subject} in the batch ${context}.`;
      case "enquiry":
        return `added an enquiry from ${subject}.`;
      case "enquiry_call":
        return `called ${subject}: ${(outcomeLabels[changes.outcome as CallOutcome] ?? "").toLowerCase()}.`;
      case "enquiry_form":
        return `added the enquiry form ${subject}.`;
      case "admission":
        return `admitted ${subject} as ${changes.admission_no}.`;
      case "class_session":
        return `opened attendance for the batch ${subject}.`;
      case "staff_punch":
        return `added a ${changes.kind === "in" ? "start" : "finish"} time for ${subject}.`;
      case "fee_plan":
        return `set the fees of ${subject} to ${formatMoney(Number(changes.total_paise) - Number(changes.discount_paise))}.`;
      case "payment":
        if (changes.received_by === null) return `of ${formatMoney(Number(changes.amount_paise))} from ${subject}, receipt ${changes.receipt_no}.`;
        return `took ${formatMoney(Number(changes.amount_paise))} from ${subject}, receipt ${changes.receipt_no}.`;
      case "refund":
        return `gave ${formatMoney(Number(changes.amount_paise))} back to ${subject}, refund ${changes.refund_no}. Reason: ${changes.reason}`;
      case "tax_settings":
        return `turned ${changes.is_on ? "on" : "off"} GST on receipts.`;
      case "message_settings":
        return "set up the reminders.";
      case "payment_settings":
        return "turned on online payment.";
      case "support_visit":
        return "from Inveon support opened your subscription details.";
      case "export":
        return `downloaded the spreadsheet ${subject}.`;
      case "assignment":
        return `gave the assignment ${changes.name}.`;
      case "quiz":
        return `prepared the ${changes.mode === "paper" ? "exam" : "quiz"} ${changes.name}.`;
      case "certificate":
        return `gave ${changes.name} the certificate ${changes.number} for ${changes.course_name}.`;
      case "live_class":
        return `planned the class ${changes.name}.`;
      case "staff_pay":
        return `set the pay of ${subject} to ${payInWords(readPay(changes)) ?? "nothing"}.`;
      case "leave":
        return `asked for leave from ${formatDay(String(changes.from_on))} to ${formatDay(String(changes.to_on))}.`;
      case "advance":
        return `gave ${subject} an advance of ${formatMoney(Number(changes.amount_paise))}.`;
      case "course_sale":
        return `put a place in the batch ${subject} on sale for ${formatMoney(Number(changes.price_paise))}.`;
      case "machine":
        return `added the fingerprint machine ${subject}.`;
      case "machine_number":
        return `gave ${subject} the number ${changes.number} on the fingerprint machine.`;
      case "holiday":
        return `added the holiday ${subject} to the calendar.`;
      case "offer":
        return `made the offer ${subject}.`;
      case "lead_account":
        return `connected ${subject} for leads.`;
      case "ai_settings":
        return `turned ${changes.is_on ? "on" : "off"} the AI assistant.`;
      case "batch_note":
        return `shared the note ${changes.title} with the batch ${context}.`;
    }
  }
  if (entityType === "member" && "areas" in changes) {
    const list = ((newValue(changes.areas) ?? []) as StaffArea[]).map((area) => areaLabels[area].name.toLowerCase());
    return list.length === 0 ? `took the extra work from ${subject}.` : `gave ${subject} this work: ${list.join(", ")}.`;
  }
  if (entityType === "member") {
    return `${newValue(changes.status) === "suspended" ? "stopped" : "restored"} access for ${subject}.`;
  }
  if (entityType === "invitation") {
    return "accepted_at" in changes ? "accepted an invitation." : `cancelled the invitation for ${subject}.`;
  }
  const group = entityType === "course_subject" ? `the course ${context}` : `the batch ${context}`;
  if ("is_active" in changes && entityType !== "branch") {
    const active = newValue(changes.is_active);
    if (entityType === "member_phone") return `removed the phone of ${subject}.`;
    if (entityType === "course" || entityType === "batch" || entityType === "enquiry_form") {
      return `${active ? "reopened" : "closed"} the ${entityType.replace("_", " ")} ${subject}.`;
    }
    if (entityType === "course_sale") return `${active ? "started" : "stopped"} the online sale of the batch ${subject}.`;
    if (entityType === "machine") return `${active ? "turned on" : "turned off"} the fingerprint machine ${subject}.`;
    if (entityType === "offer") return `${active ? "brought back" : "ended"} the offer ${subject}.`;
    if (entityType === "lead_account") return `${active ? "turned on" : "turned off"} the leads from ${subject}.`;
    if (entityType === "live_class") return `${active ? "brought back" : "cancelled"} the class ${subject}.`;
    if (entityType === "assignment" || entityType === "quiz") return `${active ? "brought back" : "removed"} the ${entityType} ${subject}.`;
    if (entityType === "chapter" || entityType === "topic") return `removed the ${entityType} ${subject} from ${context}.`;
    return active ? `added ${subject} back to ${group}.` : `removed ${subject} from ${group}.`;
  }
  if ("is_active" in changes) {
    return `${newValue(changes.is_active) ? "reopened" : "closed"} the branch ${subject}.`;
  }
  if (entityType === "topic_progress") {
    return `marked ${subject} as ${newValue(changes.completed_on) ? "completed" : "not completed"} in the batch ${context}.`;
  }
  if (entityType === "enquiry" && "status" in changes) {
    const status = newValue(changes.status);
    if (status === "open") return `reopened the enquiry from ${subject}.`;
    return `closed the enquiry from ${subject} as ${status === "admitted" ? "admitted" : "not joining"}.`;
  }
  if (entityType === "payment_settings") {
    const key = newValue(changes.key_id);
    return key ? "changed the account for online payment." : "turned off online payment.";
  }
  if (entityType === "subscription") {
    const until = newValue(changes.until);
    return `changed the subscription${subject ? ` to the plan ${subject}` : ""}${until ? `, until ${formatDay(String(until))}` : ""}.`;
  }
  if (entityType === "admission" && "left_on" in changes) {
    return newValue(changes.left_on) ? `marked ${subject} as left.` : `marked ${subject} as back.`;
  }
  if (entityType === "class_session") return `finished attendance for the batch ${subject}.`;
  if (entityType === "submission") {
    const marks = newValue(changes.marks);
    return marks === null ? `took back the marks of ${subject} to ask for the work again.` : `corrected the marks of ${subject} to ${marks}.`;
  }
  if (entityType === "staff_pay") {
    if (!["monthly_paise", "hour_paise", "class_paise", "fee_percent"].some((name) => name in changes)) {
      return `changed how the branches share the salary of ${subject}.`;
    }
    const now = payInWords(readPay(Object.fromEntries(Object.entries(changes).map(([name, change]) => [name, newValue(change)]))));
    return now ? `changed the pay of ${subject}: now ${now}.` : `ended a part of the pay of ${subject}.`;
  }
  if (entityType === "salary") {
    if (newValue(changes.status) === "cancelled") return `cancelled a salary slip of ${subject}. Reason: ${newValue(changes.cancel_reason)}`;
    return `paid the salary of ${subject}, slip ${newValue(changes.slip_no)}.`;
  }
  if (entityType === "machine_number") return `changed the number of ${subject} on the fingerprint machine to ${newValue(changes.number)}.`;
  if (entityType === "course_sale") return `changed the online sale of the batch ${subject}.`;
  if (entityType === "leave") return `set the leave of ${subject} to: ${(leaveLabels[newValue(changes.status) as LeaveStatus] ?? "changed").toLowerCase()}.`;
  if (entityType === "advance") return `cancelled an advance of ${subject}. Reason: ${newValue(changes.cancel_reason)}`;
  if (entityType === "refund") return `cancelled a refund of ${subject}. Reason: ${newValue(changes.cancel_reason)}`;
  if (entityType === "tax_settings") return "is_on" in changes ? `turned ${newValue(changes.is_on) ? "on" : "off"} GST on receipts.` : "changed the GST details.";
  if (entityType === "ai_settings") return `turned ${newValue(changes.is_on) ? "on" : "off"} the AI assistant.`;
  if (entityType === "lead_account") return `changed where the leads from ${subject} go.`;
  if (entityType === "certificate") return `cancelled a certificate of ${subject}.`;
  if (entityType === "paper_result") {
    const marks = newValue(changes.marks);
    return `corrected an exam result of ${subject} to ${marks === null ? "absent" : `${marks} marks`}.`;
  }
  if (entityType === "quiz" && "released_at" in changes) return `released the results of ${subject}.`;
  if (entityType === "quiz" && "published_at" in changes) {
    return newValue(changes.published_at) ? `showed ${subject} to the students.` : `hid ${subject} from the students.`;
  }
  if (entityType === "attendance") return `corrected ${subject} to ${newValue(changes.status)}.`;
  if (entityType === "staff_punch") return `${newValue(changes.status)} a time of ${subject}.`;
  if (entityType === "message_settings") return "changed the reminder settings.";
  if (entityType === "payment") return `cancelled a receipt of ${subject}. Reason: ${newValue(changes.cancel_reason)}`;
  if (entityType === "fee_plan") {
    const parts = Object.keys(changes).map((key) => feeLabels[key] ?? key);
    return `changed the ${new Intl.ListFormat("en").format([...new Set(parts)])} of ${subject}.`;
  }
  if (entityType === "admission" && "membership_id" in changes) return `connected a login to ${subject}'s admission.`;
  const fields = [...new Set(Object.keys(changes).map((key) => fieldLabels[key] ?? key))];
  const owner = entityType === "institute" ? "institute" : `${subject} ${entityType.replace("_", " ")}`;
  return `changed the ${owner}'s ${new Intl.ListFormat("en").format(fields)}.`;
}
