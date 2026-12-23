import { z } from "zod";
import type { Choice } from "./choices";
import { parseCells } from "./csv";
import { phoneKey } from "./enquiries";
import { studentForm } from "./forms";
import { MAX_ROWS } from "./imports";
import { parseMoney } from "./money";

/** The columns of the import, each with the other headings that people use for it. */
export const columns = {
  name: ["Student name", "name", "student"],
  phone: ["Phone", "mobile", "phone number", "mobile number", "contact number"],
  email: ["Email", "email address", "email id"],
  guardianName: ["Parent name", "parent", "guardian", "guardian name", "father name", "parent or guardian"],
  guardianPhone: ["Parent phone", "parents phone", "guardian phone", "parent mobile", "parent phone number"],
  course: ["Course", "course name"],
  batch: ["Batch", "batch name"],
  admittedOn: ["Admission date", "admitted on", "date of admission", "joining date"],
  fees: ["Fees to pay", "balance", "fees due", "pending fees"],
  dueOn: ["Pay by", "due date", "due on", "fees due on"],
  birthDate: ["Date of birth", "birth date", "dob"],
  whatsapp: ["Agreed to WhatsApp", "whatsapp"],
} as const;
type Column = keyof typeof columns;
export const headings = Object.values(columns).map(([heading]) => heading);
const required: Column[] = ["name", "phone", "course", "admittedOn"];

const plain = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Reads 2027-01-04, 04/01/2027, 04-01-2027 and 4 Jan 2027. The day comes before the month, as in India. */
export function parseDay(text: string): string | null {
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const local = text.match(/^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3,9})[-/. ,]+(\d{4})$/);
  if (!iso && !local) return null;
  const [year, month, day] = iso ? iso.slice(1) : [local![3], local![2], local![1]];
  const number = /^\d+$/.test(month) ? Number(month) : months.indexOf(month.slice(0, 3).toLowerCase()) + 1;
  const result = `${year}-${String(number).padStart(2, "0")}-${day.padStart(2, "0")}`;
  return z.iso.date().safeParse(result).success ? result : null;
}

export type Student = z.output<typeof studentForm> & {
  courseId: string;
  batchId: string | null;
  admittedOn: string;
  fees: { amount: number; dueOn: string } | null;
};
export type ImportRow = {
  line: number; name: string; phone: string; course: string; batch: string; admittedOn: string | null;
  problems: string[]; exists: boolean; student?: Student;
};

/** The same person on the same course, however the name and the phone are written. */
export const studentKey = (name: string, phone: string, courseId: string) =>
  `${name.trim().toLowerCase().replace(/\s+/g, " ")}|${phoneKey(phone)}|${courseId}`;

type Lists = { courses: Choice[]; batches: (Choice & { courseId: string })[]; existing: Set<string>; today: string };

/** Finds the columns by their headings, in any order. Returns words when the table cannot be read. */
export function readTable<Name extends string>(text: string, columns: Record<Name, readonly string[]>, required: NoInfer<Name>[], many: string) {
  const [head, ...rows] = parseCells(text);
  if (!head) return "Paste the rows, or choose a file.";
  const place = new Map<Name, number>();
  for (const [column, names] of Object.entries(columns) as [Name, readonly string[]][]) {
    const index = head.cells.findIndex((cell) => names.some((name) => plain(name) === plain(cell)));
    if (index >= 0) place.set(column, index);
  }
  const missing = required.filter((column) => !place.has(column)).map((column) => columns[column][0]);
  if (missing.length > 0) return `The first row must hold the headings. Missing: ${missing.join(", ")}.`;
  if (rows.length === 0) return `There are no ${many} under the headings.`;
  if (rows.length > MAX_ROWS) return `Import at most ${MAX_ROWS} ${many} at a time. This list has ${rows.length}.`;
  return rows.map(({ line, cells }) => ({ line, get: (column: Name) => cells[place.get(column) ?? -1] ?? "" }));
}

export function readStudents(text: string, { courses, batches, existing, today }: Lists): ImportRow[] | string {
  const table = readTable(text, columns, required, "students");
  if (typeof table === "string") return table;

  const seen = new Map<string, number>();
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return table.map(({ line, get }) => {
    const problems: string[] = [];
    const parsed = studentForm.safeParse({
      name: get("name"), phone: get("phone"), email: get("email"), guardianName: get("guardianName"),
      guardianPhone: get("guardianPhone"), emailOk: "on", whatsappOk: /^(y|yes|true|1)$/i.test(get("whatsapp")) ? "on" : undefined,
    });
    if (!parsed.success) {
      const labels: Record<string, string> = {
        name: "Student name", phone: "Phone", email: "Email", guardianName: "Parent name", guardianPhone: "Parent phone",
      };
      for (const issue of parsed.error.issues) problems.push(`${labels[String(issue.path[0])]}: ${issue.message}`);
    }
    const course = courses.find((item) => same(item.name, get("course")));
    if (!course) problems.push(get("course") ? `There is no open course “${get("course")}”.` : "Enter a course.");
    const batch = batches.find((item) => item.courseId === course?.id && same(item.name, get("batch")));
    if (get("batch") && course && !batch) problems.push(`There is no open batch “${get("batch")}” of this course in the branch.`);
    const admittedOn = parseDay(get("admittedOn"));
    const birthDate = parseDay(get("birthDate"));
    if (get("birthDate") && !birthDate) problems.push("Date of birth: write it like 04/01/2012.");
    if (!admittedOn) problems.push("Admission date: write it like 04/01/2027.");
    else if (admittedOn > today) problems.push("The admission date is in the future.");

    let fees: Student["fees"] = null;
    if (get("fees") && !/^0+(\.0+)?$/.test(get("fees"))) {
      const amount = parseMoney(get("fees"));
      const dueOn = parseDay(get("dueOn"));
      if (!amount) problems.push("Fees to pay: enter an amount in rupees.");
      if (!dueOn) problems.push("Pay by: write the date like 04/01/2027.");
      if (amount && dueOn) fees = { amount, dueOn };
    }

    let exists = false;
    if (parsed.success && course) {
      const key = studentKey(parsed.data.name, parsed.data.phone, course.id);
      const earlier = seen.get(key);
      if (earlier) problems.push(`This is the same student as in row ${earlier}.`);
      else seen.set(key, line);
      exists = existing.has(key);
    }
    return {
      line, name: get("name"), phone: get("phone"), course: get("course"), batch: get("batch"), admittedOn, problems, exists,
      student: parsed.success && course && admittedOn && problems.length === 0
        ? { ...parsed.data, birthDate, courseId: course.id, batchId: batch?.id ?? null, admittedOn, fees }
        : undefined,
    };
  });
}
