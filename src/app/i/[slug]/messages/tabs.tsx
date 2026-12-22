import { Tabs } from "@/components/list-tools";

export function MessageTabs({ slug, current }: { slug: string; current: "list" | "settings" }) {
  const base = `/i/${slug}/messages`;
  return (
    <Tabs
      label="Messages"
      items={[
        { href: base, label: "Sent messages", current: current === "list" },
        { href: `${base}/settings`, label: "Reminder settings", current: current === "settings" },
      ]}
    />
  );
}
