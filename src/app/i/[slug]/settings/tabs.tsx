import { Tabs } from "@/components/list-tools";

export function SettingsTabs({ slug, current }: { slug: string; current: "institute" | "safety" | "tax" | "payments" | "leads" | "assistant" }) {
  const base = `/i/${slug}/settings`;
  return (
    <Tabs
      label="Settings"
      items={[
        { href: base, label: "Institute", current: current === "institute" },
        { href: `${base}/safety`, label: "Sign-in rules", current: current === "safety" },
        { href: `${base}/tax`, label: "GST", current: current === "tax" },
        { href: `${base}/payments`, label: "Online payment", current: current === "payments" },
        { href: `${base}/leads`, label: "Facebook and WhatsApp leads", current: current === "leads" },
        { href: `${base}/assistant`, label: "AI assistant", current: current === "assistant" },
      ]}
    />
  );
}
