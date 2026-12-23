import type { MemberRole, StaffArea } from "@/db/schema";

export const roleLabels: Record<MemberRole, string> = {
  owner: "Owner",
  branch_admin: "Branch admin",
  teacher: "Teacher",
  student: "Student",
  team: "Team member",
};

/** What a team member can be given to do, in the order the choices are shown. */
export const areaLabels: Record<StaffArea, { name: string; text: string }> = {
  enquiries: { name: "Enquiries", text: "Enquiry forms, calls, leads and offers" },
  admissions: { name: "Admissions", text: "Admit students and send their invitations" },
  fees: { name: "Fees", text: "Set fees, take payments and see what is due" },
  teaching: { name: "Teaching", text: "All batches, attendance, quizzes and certificates" },
  salaries: { name: "Staff times and salaries", text: "Approve times and pay teachers, but not themselves" },
};
export const areas = Object.keys(areaLabels) as StaffArea[];

export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
