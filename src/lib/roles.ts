import type { MemberRole } from "@/db/schema";

export const roleLabels: Record<MemberRole, string> = {
  owner: "Owner",
  branch_admin: "Branch admin",
  teacher: "Teacher",
  student: "Student",
};

export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
