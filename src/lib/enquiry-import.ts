import { z } from "zod";
import type { Choice } from "./choices";
import { manualSources, phoneKey, sourceLabels } from "./enquiries";
import { newEnquiryForm } from "./forms";
import { parseDay, readTable } from "./student-import";

/** The columns of the import, each with the other headings that people use for it. */
const columns = {
  name: ["Name", "student name", "full name", "student"],
  phone: ["Phone", "mobile", "phone number", "mobile number", "contact number", "whatsapp number"],
  email: ["Email", "email address", "email id"],
  course: ["Course", "course name", "interested in"],
  message: ["Message", "note", "notes", "remarks", "comment", "comments"],
  source: ["How they reached you", "source", "lead source"],
  nextCallOn: ["Call on", "next call", "follow up", "follow up date", "next call date"],
} as const;
export const enquiryHeadings = Object.values(columns).map(([heading]) => heading);

export type NewEnquiry = z.output<typeof newEnquiryForm>;
type Row = { line: number; name: string; details: string; problems: string[]; exists: boolean; enquiry?: NewEnquiry };

/** The same person, however the name and the phone are written. */
export const enquiryKey = (name: string, phone: string) => `${name.trim().toLowerCase().replace(/\s+/g, " ")}|${phoneKey(phone)}`;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const labels: Record<string, string> = { name: "Name", phone: "Phone", email: "Email", message: "Message" };

export function readEnquiries(text: string, { branchId, courses, existing, today }: { branchId: string; courses: Choice[]; existing: Set<string>; today: string }): Row[] | string {
  const table = readTable(text, columns, ["name", "phone"], "enquiries");
  if (typeof table === "string") return table;
  const seen = new Map<string, number>();
  return table.map(({ line, get }) => {
    const problems: string[] = [];
    const course = courses.find((item) => same(item.name, get("course")));
    if (get("course") && !course) problems.push(`There is no open course “${get("course")}”.`);
    const nextCallOn = get("nextCallOn") ? parseDay(get("nextCallOn")) : today;
    if (!nextCallOn) problems.push("Call on: write the date like 04/01/2027.");
    // Other words for where someone came from are kept in the message, so that nothing is lost.
    const source = manualSources.find((item) => same(sourceLabels[item], get("source")));
    const message = [get("message"), !source && get("source") && `Source: ${get("source")}`].filter(Boolean).join("\n");
    const parsed = newEnquiryForm.safeParse({
      name: get("name"), phone: get("phone"), email: get("email"), courseId: course?.id ?? "", message, branchId, source: source ?? "other", nextCallOn: nextCallOn ?? "",
    });
    if (!parsed.success) for (const issue of parsed.error.issues) problems.push(`${labels[String(issue.path[0])] ?? "Row"}: ${issue.message}`);
    let exists = false;
    if (parsed.success) {
      const key = enquiryKey(parsed.data.name, parsed.data.phone);
      const earlier = seen.get(key);
      if (earlier) problems.push(`This is the same person as in row ${earlier}.`);
      else seen.set(key, line);
      exists = existing.has(key);
    }
    return {
      line, name: get("name"), problems, exists, details: [get("phone"), course?.name].filter(Boolean).join(", "),
      enquiry: parsed.success && problems.length === 0 ? parsed.data : undefined,
    };
  });
}
