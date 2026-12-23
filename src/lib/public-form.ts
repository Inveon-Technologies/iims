import "server-only";
import { sql } from "drizzle-orm";
import { cache } from "react";
import { asVisitor } from "@/db";

export type PublicForm = {
  institute_name: string;
  brand_color: string;
  branch_name: string;
  address: string | null;
  phone: string | null;
  course_name: string | null;
  courses: { id: string; name: string }[];
  offers: { name: string; details: string | null; ends_on: string; course: string | null }[];
};

export const findPublicForm = cache(async (code: string) => {
  const { rows } = await asVisitor((tx) => tx.execute<PublicForm>(sql`select * from get_enquiry_form(${code})`));
  return rows[0] ?? null;
});
