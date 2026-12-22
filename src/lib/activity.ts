import type { EntityType, MemberRole } from "@/db/schema";
import { roleLabels } from "./roles";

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
  description: "description",
  position: "place in the list",
  starts_on: "start date",
  ends_on: "end date",
  weekdays: "days",
  starts_at: "times",
  ends_at: "times",
  room: "room",
  online_link: "online link",
};

const newValue = (change: unknown) => (change as { to?: unknown } | undefined)?.to;
const roleName = (role: unknown) => (roleLabels[role as MemberRole] ?? "member").toLowerCase();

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
      case "batch_note":
        return `shared the note ${changes.title} with the batch ${context}.`;
    }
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
    if (entityType === "course" || entityType === "batch") {
      return `${active ? "reopened" : "closed"} the ${entityType} ${subject}.`;
    }
    if (entityType === "chapter" || entityType === "topic") return `removed the ${entityType} ${subject} from ${context}.`;
    return active ? `added ${subject} back to ${group}.` : `removed ${subject} from ${group}.`;
  }
  if ("is_active" in changes) {
    return `${newValue(changes.is_active) ? "reopened" : "closed"} the branch ${subject}.`;
  }
  if (entityType === "topic_progress") {
    return `marked ${subject} as ${newValue(changes.completed_on) ? "completed" : "not completed"} in the batch ${context}.`;
  }
  const fields = [...new Set(Object.keys(changes).map((key) => fieldLabels[key] ?? key))];
  const owner = entityType === "institute" ? "institute" : `${subject} ${entityType.replace("_", " ")}`;
  return `changed the ${owner}'s ${new Intl.ListFormat("en").format(fields)}.`;
}
