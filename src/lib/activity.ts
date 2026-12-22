import type { MemberRole } from "@/db/schema";
import { roleLabels } from "./roles";

type Entry = {
  action: "created" | "updated";
  entityType: "institute" | "branch" | "member" | "invitation";
  changes: Record<string, unknown>;
  subject: string | null;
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
};

const newValue = (change: unknown) => (change as { to?: unknown } | undefined)?.to;
const roleName = (role: unknown) => (roleLabels[role as MemberRole] ?? "member").toLowerCase();

/** Turns one stored change into words that follow the person's name. */
export function describeChange({ action, entityType, changes, subject }: Entry): string {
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
    }
  }
  if (entityType === "member") {
    return `${newValue(changes.status) === "suspended" ? "stopped" : "restored"} access for ${subject}.`;
  }
  if (entityType === "invitation") {
    return "accepted_at" in changes ? "accepted an invitation." : `cancelled the invitation for ${subject}.`;
  }
  if ("is_active" in changes) {
    return `${newValue(changes.is_active) ? "reopened" : "closed"} the branch ${subject}.`;
  }
  const fields = [...new Set(Object.keys(changes).map((key) => fieldLabels[key] ?? key))];
  const owner = entityType === "branch" ? `${subject} branch` : "institute";
  return `changed the ${owner}'s ${new Intl.ListFormat("en").format(fields)}.`;
}
