import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import type { EnquirySource, EnquiryStatus, PaymentMethod } from "@/db/schema";
import { sourceLabels, statusLabels } from "./enquiries";
import { addMonths, methodLabels, refundLabels } from "./money";
import { states } from "./tax";

type Row = Record<string, string | number | null>;
type Cell = string | number | null;
type Scope = { instituteId: string; branchId: string | null; month: string; date: string; timezone: string };
type Sheet = {
  title: string; about: string;
  /** Whether it holds one month or everything. */
  monthly: boolean;
  query: (scope: Scope) => SQL;
  columns: [heading: string, value: (row: Row) => Cell][];
};

const get = (name: string) => (row: Row) => row[name];
// Dashes and a plus sign would make a spreadsheet calculate with the number.
const phone = (name: string) => (row: Row) => (row[name] === null ? null : String(row[name]).replace(/\D/g, ""));
const rupees = (name: string) => (row: Row) => Number(row[name] ?? 0) / 100;
// A cancelled document has no tax to report.
const tax = (name: string) => (row: Row) => (row[name] === null || row.cancel_reason ? null : Number(row[name]) / 100);
const taxColumns: Sheet["columns"] = [
  ["Value before tax", tax("taxable_paise")], ["CGST", tax("cgst_paise")], ["SGST", tax("sgst_paise")], ["IGST", tax("igst_paise")],
];
const branch = (branchId: string | null) =>
  branchId ? sql`and b.id = ${branchId}` : sql`and b.id in (select app_private.managed_branches())`;

/** The database limits every sheet to the branches that the person manages. Dates look like 2027-01-04. */
export const sheets = {
  students: {
    title: "Students", about: "Every admission with contact details, course and what is still to pay", monthly: false,
    query: ({ instituteId, branchId }) => sql`
      select a.admission_no, a.name, a.phone, a.email, a.guardian_name, a.guardian_phone, a.birth_date::text, a.consent_on::text, c.name as course, b.name as branch,
             a.admitted_on::text, case when a.membership_id is null then 'No' else 'Yes' end as login,
             f.total_paise - f.discount_paise as fees, p.paid, f.total_paise - f.discount_paise - coalesce(p.paid, 0) as balance
      from admissions a
      join branches b on b.id = a.branch_id
      join courses c on c.id = a.course_id
      left join fee_plans f on f.admission_id = a.id
      left join (
        select admission_id, sum(amount) as paid from (
          select admission_id, amount_paise as amount from payments where cancelled_at is null
          union all
          select admission_id, -amount_paise from refunds where cancelled_at is null and payment_id is not null
        ) x group by 1
      ) p on p.admission_id = a.id
      where a.institute_id = ${instituteId} ${branch(branchId)}
      order by b.name, a.number`,
    columns: [
      ["Admission no.", get("admission_no")], ["Student name", get("name")], ["Phone", phone("phone")], ["Email", get("email")],
      ["Parent name", get("guardian_name")], ["Parent phone", phone("guardian_phone")],
      ["Date of birth", get("birth_date")], ["Parent agreed on", get("consent_on")], ["Course", get("course")],
      ["Branch", get("branch")], ["Admission date", get("admitted_on")], ["Has a login", get("login")],
      ["Fees", rupees("fees")], ["Paid", rupees("paid")], ["Balance", rupees("balance")],
    ],
  },
  due: {
    title: "Fees due", about: "Every unpaid instalment, with overdue ones first", monthly: false,
    query: ({ instituteId, branchId, date }) => sql`
      select a.admission_no, a.name, a.phone, a.guardian_phone, c.name as course, b.name as branch, i.due_on::text,
             i.amount_paise - i.paid_paise as due, greatest(0, ${date}::date - i.due_on) as late
      from fee_instalments i
      join admissions a on a.id = i.admission_id
      join branches b on b.id = a.branch_id
      join courses c on c.id = a.course_id
      where i.institute_id = ${instituteId} and i.paid_paise < i.amount_paise ${branch(branchId)}
      order by i.due_on, a.name, a.id`,
    columns: [
      ["Due date", get("due_on")], ["Days late", (row) => Number(row.late)], ["Student name", get("name")],
      ["Admission no.", get("admission_no")], ["Phone", phone("phone")], ["Parent phone", phone("guardian_phone")],
      ["Course", get("course")], ["Branch", get("branch")], ["To pay", rupees("due")],
    ],
  },
  receipts: {
    title: "Receipts", about: "Every payment in the month, with cancelled receipts marked", monthly: true,
    query: ({ instituteId, branchId, month }) => sql`
      select p.receipt_no, p.paid_on::text, p.student_name, p.course_name, b.name as branch, p.method, p.reference,
             p.amount_paise as amount, p.received_by_name, p.cancel_reason, p.gstin, p.place_of_supply, p.gst_rate::float8 as gst_rate,
             p.taxable_paise, p.cgst_paise, p.sgst_paise, p.igst_paise
      from payments p join branches b on b.id = p.branch_id
      where p.institute_id = ${instituteId} and p.paid_on >= ${month} and p.paid_on < ${addMonths(month, 1)} ${branch(branchId)}
      order by p.paid_on, b.name, p.number`,
    columns: [
      ["Receipt no.", get("receipt_no")], ["Paid on", get("paid_on")], ["Student name", get("student_name")],
      ["Course", get("course_name")], ["Branch", get("branch")], ["Method", (row) => methodLabels[row.method as PaymentMethod]],
      ["Reference", get("reference")], ["Received by", get("received_by_name")],
      // A cancelled receipt counts for nothing, so that the column adds up to what was collected.
      ["Amount", (row) => (row.cancel_reason ? 0 : Number(row.amount) / 100)],
      ["Cancelled amount", (row) => (row.cancel_reason ? Number(row.amount) / 100 : null)],
      ["Reason for cancelling", get("cancel_reason")],
      ["GST number", get("gstin")], ["Place of supply", (row) => states[String(row.place_of_supply)] ?? null], ["GST rate", get("gst_rate")],
      ...taxColumns,
    ],
  },
  refunds: {
    title: "Refunds", about: "Money given back in the month", monthly: true,
    query: ({ instituteId, branchId, month }) => sql`
      select r.refund_no, r.refunded_on::text, r.student_name, b.name as branch, p.receipt_no, r.method, r.reference, r.provider_id,
             r.amount_paise as amount, r.reason, r.status, r.made_by_name, r.cancel_reason, r.taxable_paise, r.cgst_paise, r.sgst_paise, r.igst_paise
      from refunds r join branches b on b.id = r.branch_id left join payments p on p.id = r.payment_id
      where r.institute_id = ${instituteId} and r.refunded_on >= ${month} and r.refunded_on < ${addMonths(month, 1)} ${branch(branchId)}
      order by r.refunded_on, b.name, r.number`,
    columns: [
      ["Refund no.", get("refund_no")], ["Date", get("refunded_on")], ["Student name", get("student_name")], ["Branch", get("branch")],
      ["For receipt", get("receipt_no")], ["Method", (row) => methodLabels[row.method as PaymentMethod]],
      ["Reference", (row) => row.reference ?? row.provider_id], ["Recorded by", get("made_by_name")], ["Reason", get("reason")],
      ["State", (row) => (row.cancel_reason ? "Cancelled" : refundLabels[row.status as keyof typeof refundLabels])],
      ["Amount", (row) => (row.cancel_reason ? 0 : Number(row.amount) / 100)], ["Reason for cancelling", get("cancel_reason")],
      ...taxColumns,
    ],
  },
  attendance: {
    title: "Attendance", about: "Every student in every class of the month", monthly: true,
    query: ({ instituteId, branchId, month }) => sql`
      select s.held_on::text, c.name as course, t.name as batch, b.name as branch, x.name, x.status
      from class_sessions s
      join attendance x on x.session_id = s.id
      join batches t on t.id = s.batch_id
      join courses c on c.id = t.course_id
      join branches b on b.id = s.branch_id
      where s.institute_id = ${instituteId} and s.held_on >= ${month} and s.held_on < ${addMonths(month, 1)} ${branch(branchId)}
      order by s.held_on, b.name, t.name, x.name`,
    columns: [
      ["Date", get("held_on")], ["Branch", get("branch")], ["Course", get("course")], ["Batch", get("batch")],
      ["Student name", get("name")],
      ["Attendance", (row) => ({ present: "Present", absent: "Absent", waiting: "Waiting for approval" })[String(row.status)] ?? null],
    ],
  },
  salaries: {
    title: "Salaries", about: "Every salary slip of the month, with the part each branch pays", monthly: true,
    query: ({ instituteId, branchId, month }) => sql`
      select s.slip_no, s.name, b.name as branch, s.monthly_paise, s.later_paise, app_private.basis_sum(s.basis, null) as worked_out, s.net_paise, s.paid_on::text, s.method, s.reference, s.cancel_reason,
             (select string_agg(x ->> 'label' || ' ' || round((x ->> 'amount')::numeric / 100, 2), ', ') from jsonb_array_elements(s.lines) x) as lines,
             (select string_agg(x ->> 'branch' || ' ' || round((x ->> 'amount')::numeric / 100, 2), ', ') from jsonb_array_elements(s.shares) x) as shares
      from salaries s join branches b on b.id = s.branch_id
      where s.institute_id = ${instituteId} and s.month = ${month} and s.status <> 'draft' ${branch(branchId)}
      order by b.name, s.number`,
    columns: [
      ["Slip no.", get("slip_no")], ["Name", get("name")], ["Paid by branch", get("branch")], ["Monthly salary", rupees("monthly_paise")],
      ["Worked out for the month", rupees("worked_out")],
      ["Added or taken away", get("lines")], ["Left for the next salary", rupees("later_paise")], ["Part of each branch", get("shares")], ["Paid on", get("paid_on")],
      ["Method", (row) => methodLabels[row.method as PaymentMethod]], ["Reference", get("reference")],
      // A cancelled slip counts for nothing, so that the column adds up to what was paid.
      ["Paid", (row) => (row.cancel_reason ? 0 : Number(row.net_paise) / 100)],
      ["Reason for cancelling", get("cancel_reason")],
    ],
  },
  staff: {
    title: "Staff times", about: "Start and finish times of teachers and branch admins in the month", monthly: true,
    query: ({ instituteId, branchId, month, timezone }) => sql`
      select p.day::text, p.name, b.name as branch, p.kind, p.status, to_char(p.punched_at at time zone ${timezone}, 'HH24:MI') as time
      from staff_punches p join branches b on b.id = p.branch_id
      where p.institute_id = ${instituteId} and p.day >= ${month} and p.day < ${addMonths(month, 1)} ${branch(branchId)}
      order by p.day, b.name, p.name, p.punched_at`,
    columns: [
      ["Date", get("day")], ["Name", get("name")], ["Branch", get("branch")],
      ["Start or finish", (row) => (row.kind === "in" ? "Start" : "Finish")], ["Time", get("time")],
      ["Decision", (row) => ({ approved: "Approved", declined: "Declined", waiting: "Waiting for approval" })[String(row.status)] ?? null],
    ],
  },
  enquiries: {
    title: "Enquiries", about: "Enquiries received in the month and what became of them", monthly: true,
    query: ({ instituteId, branchId, month, timezone }) => sql`
      select (e.created_at at time zone ${timezone})::date::text as day, e.name, e.phone, e.email, c.name as course,
             b.name as branch, e.source, e.status, e.next_call_on::text
      from enquiries e join branches b on b.id = e.branch_id left join courses c on c.id = e.course_id
      where e.institute_id = ${instituteId} and e.created_at >= ${month}::timestamp at time zone ${timezone}
        and e.created_at < ${addMonths(month, 1)}::timestamp at time zone ${timezone} ${branch(branchId)}
      order by e.created_at`,
    columns: [
      ["Received on", get("day")], ["Name", get("name")], ["Phone", phone("phone")], ["Email", get("email")],
      ["Course", get("course")], ["Branch", get("branch")], ["Source", (row) => sourceLabels[row.source as EnquirySource]],
      ["Status", (row) => statusLabels[row.status as EnquiryStatus]], ["Next call", get("next_call_on")],
    ],
  },
} satisfies Record<string, Sheet>;

export type SheetId = keyof typeof sheets;
export const isSheet = (id: string): id is SheetId => Object.hasOwn(sheets, id);

/** The headings and rows of one sheet. */
export async function loadSheet(tx: Transaction, id: SheetId, scope: Scope): Promise<Cell[][]> {
  const sheet: Sheet = sheets[id];
  const { rows } = await tx.execute<Row>(sheet.query(scope));
  return [sheet.columns.map(([heading]) => heading), ...rows.map((row) => sheet.columns.map(([, value]) => value(row)))];
}

/** A month such as 2027-01, or the current one. */
export const readMonth = (value: unknown, today: string) =>
  typeof value === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7);
