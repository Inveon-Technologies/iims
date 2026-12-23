import "server-only";
import { sql } from "drizzle-orm";
import { cache } from "react";
import { asVisitor } from "@/db";

export type CourseOnSale = {
  code: string;
  batch_id: string;
  course: string;
  batch: string;
  branch: string;
  description: string | null;
  details: string | null;
  price: number;
  left: number | null;
  starts_on: string;
  ends_on: string | null;
  weekdays: number[];
  starts_at: string;
  ends_at: string;
  online: boolean;
  subjects: { name: string; chapters: { name: string; topics: number }[] }[];
};
export type CourseShop = {
  institute_name: string;
  brand_color: string;
  logo: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  takes_money: boolean;
  courses: CourseOnSale[];
};

/** What the public pages show, for all courses on sale or for the one with this code. */
export const findShop = cache(async (slug: string, code: string | null = null) => {
  const { rows } = await asVisitor((tx) => tx.execute<CourseShop>(sql`select * from get_course_shop(${slug}, ${code})`));
  return rows[0] ?? null;
});
