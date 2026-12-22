import type { BranchRow } from "@/lib/dashboard";
import { formatMoney } from "@/lib/money";
import type { Progress } from "@/lib/teaching";
import { Badge, Card } from "./ui";

type Batch = { batch: { branchId: string }; progress?: Progress };
const monthName = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" });
const percent = (part: number, whole: number) => (whole === 0 ? "–" : `${Math.round((part / whole) * 100)}%`);

/** How each branch is doing this month: a table on a computer, and one block for each branch on a phone. */
export function BranchFigures({ rows, batches, date }: { rows: BranchRow[]; batches: Batch[]; date: string }) {
  const syllabus = (branchIds: Set<string>) => {
    const mine = batches.flatMap(({ batch, progress }) => (progress && branchIds.has(batch.branchId) ? [progress] : []));
    return percent(mine.reduce((sum, item) => sum + item.done, 0), mine.reduce((sum, item) => sum + item.total, 0));
  };
  const sum = (key: Exclude<keyof BranchRow, "id" | "name" | "open">) => rows.reduce((total, row) => total + row[key], 0);
  const total: BranchRow = {
    id: "total", name: "All branches", open: true, students: sum("students"), enquiries: sum("enquiries"),
    admissions: sum("admissions"), collected: sum("collected"), collectedBefore: sum("collectedBefore"),
    overdue: sum("overdue"), present: sum("present"), marked: sum("marked"),
  };
  const all = rows.length > 1 ? [...rows, total] : rows;
  const cells = (row: BranchRow): [label: string, value: string, alert?: boolean][] => [
    ["Students", String(row.students)],
    ["Enquiries", String(row.enquiries)],
    ["Admissions", String(row.admissions)],
    ["Collected", formatMoney(row.collected)],
    ["Last month", formatMoney(row.collectedBefore)],
    ["Overdue", formatMoney(row.overdue), row.overdue > 0],
    ["Attendance", percent(row.present, row.marked)],
    ["Syllabus", syllabus(new Set(row.id === "total" ? rows.map(({ id }) => id) : [row.id]))],
  ];

  return (
    <section className="mt-8">
      <h2 className="mb-1 text-lg font-bold">{monthName.format(new Date(`${date}T00:00:00Z`))} by branch</h2>
      <p className="mb-3 text-sm text-stone-600">
        Enquiries, admissions, collection and attendance count from the 1st. Last month is the whole month.
      </p>
      <Card>
        <table className="w-full text-sm max-xl:block">
          <thead className="max-xl:sr-only">
            <tr className="border-b border-stone-300 text-stone-600">
              <th scope="col" className="pb-2 text-left font-medium">Branch</th>
              {cells(total).map(([label]) => (
                <th key={label} scope="col" className="pb-2 pl-3 text-right font-medium">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200 max-xl:block">
            {all.map((row) => (
              <tr key={row.id} className={`max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-4 max-xl:py-3 max-xl:first:pt-0 max-xl:last:pb-0 sm:max-xl:grid-cols-4 ${row.id === "total" ? "font-semibold" : ""}`}>
                <th scope="row" className="py-3 text-left font-medium max-xl:col-span-full max-xl:py-1 max-xl:text-base">
                  {row.name} {!row.open && <Badge muted>Closed</Badge>}
                </th>
                {cells(row).map(([label, value, alert]) => (
                  <td key={label} className={`tabular-nums max-xl:py-1 xl:py-3 xl:pl-3 xl:text-right xl:whitespace-nowrap ${alert ? "text-red-700" : ""}`}>
                    <span aria-hidden className="block text-xs font-normal text-stone-600 xl:hidden">{label}</span>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}
