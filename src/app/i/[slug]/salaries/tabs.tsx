import { Tabs } from "@/components/list-tools";

export function SalaryTabs({ slug, current }: { slug: string; current: "months" | "pay" | "advances" }) {
  const base = `/i/${slug}/salaries`;
  return (
    <Tabs
      label="Salaries"
      items={[
        { href: base, label: "Month by month", current: current === "months" },
        { href: `${base}/pay`, label: "Pay and splits", current: current === "pay" },
        { href: `${base}/advances`, label: "Advances", current: current === "advances" },
      ]}
    />
  );
}
