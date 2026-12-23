import { Tabs } from "@/components/list-tools";
import { Button, SelectField } from "@/components/ui";
import type { Choice } from "@/lib/choices";

export function FeeTabs({ slug, current }: { slug: string; current: "due" | "receipts" | "refunds" | "report" }) {
  const base = `/i/${slug}/fees`;
  return (
    <div className="print:hidden">
      <Tabs
        label="Fees"
        items={[
          { href: base, label: "Who has to pay", current: current === "due" },
          { href: `${base}/receipts`, label: "Receipts", current: current === "receipts" },
          { href: `${base}/refunds`, label: "Refunds", current: current === "refunds" },
          { href: `${base}/report`, label: "Collection report", current: current === "report" },
        ]}
      />
    </div>
  );
}

type Filter = { label: string; name: string; value: string; all?: string; options: Choice[] };

/** Lists to choose from above a table. The choice goes into the page's address. */
export function Filters({ filters, keep = {} }: { filters: Filter[]; keep?: Record<string, string> }) {
  return (
    <form className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {filters.map(({ label, name, value, all, options }) => (
        <div key={name} className="w-full sm:w-52">
          <SelectField key={value} label={label} name={name} defaultValue={value}>
            {all && <option value="">{all}</option>}
            {options.map((option) => (
              <option key={option.id} value={option.id}>{option.name}</option>
            ))}
          </SelectField>
        </div>
      ))}
      <Button variant="secondary">Show</Button>
    </form>
  );
}
