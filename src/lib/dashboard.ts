import "server-only";
import { sql } from "drizzle-orm";
import type { Transaction } from "@/db/as-user";
import { addMonths } from "./money";

export type BranchRow = {
  id: string; name: string; open: boolean;
  students: number; enquiries: number; admissions: number;
  collected: number; collectedBefore: number; overdue: number;
  present: number; marked: number;
};

/** This month's figures for each branch the person manages, in one query. */
export async function loadBranchFigures(tx: Transaction, instituteId: string, date: string): Promise<BranchRow[]> {
  const month = `${date.slice(0, 7)}-01`;
  const before = addMonths(month, -1);
  const { rows } = await tx.execute<Record<keyof BranchRow, unknown>>(sql`
    with zone as (select timezone from institutes where id = ${instituteId})
    select b.id, b.name, b.is_active as open, s.students, e.enquiries, a.admissions,
           coalesce(p.collected, 0) - coalesce(r.refunded, 0) as collected,
           coalesce(p.before, 0) - coalesce(r.before, 0) as "collectedBefore", f.overdue, t.present, t.marked
    from branches b
    left join (
      -- Students with a login, and those who were admitted but have not signed in yet.
      select branch_id, sum(people) as students from (
        select branch_id, count(*) as people from memberships
        where institute_id = ${instituteId} and role = 'student' and status = 'active' group by 1
        union all
        select branch_id, count(distinct (lower(name), right(regexp_replace(phone, '\\D', '', 'g'), 10))) from admissions
        where institute_id = ${instituteId} and membership_id is null and left_on is null group by 1
      ) x group by 1
    ) s on s.branch_id = b.id
    left join (
      select branch_id, count(*) as enquiries from enquiries
      where institute_id = ${instituteId} and created_at >= ${month}::timestamp at time zone (select timezone from zone) group by 1
    ) e on e.branch_id = b.id
    left join (
      select branch_id, count(*) as admissions from admissions
      where institute_id = ${instituteId} and admitted_on between ${month} and ${date} group by 1
    ) a on a.branch_id = b.id
    left join (
      select branch_id, sum(amount_paise) filter (where paid_on >= ${month}) as collected,
             sum(amount_paise) filter (where paid_on < ${month}) as before
      from payments where institute_id = ${instituteId} and cancelled_at is null and paid_on >= ${before} group by 1
    ) p on p.branch_id = b.id
    left join (
      select branch_id, sum(amount_paise) filter (where refunded_on >= ${month}) as refunded,
             sum(amount_paise) filter (where refunded_on < ${month}) as before
      from refunds where institute_id = ${instituteId} and cancelled_at is null and payment_id is not null and refunded_on >= ${before} group by 1
    ) r on r.branch_id = b.id
    left join (
      select branch_id, sum(amount_paise - paid_paise) as overdue from fee_instalments
      where institute_id = ${instituteId} and due_on < ${date} and paid_paise < amount_paise group by 1
    ) f on f.branch_id = b.id
    left join (
      select c.branch_id, count(*) filter (where x.status = 'present') as present, count(*) as marked
      from class_sessions c join attendance x on x.session_id = c.id and x.status <> 'waiting'
      where c.institute_id = ${instituteId} and c.held_on >= ${month} group by 1
    ) t on t.branch_id = b.id
    where b.institute_id = ${instituteId} and b.id in (select app_private.managed_branches())
    order by b.is_active desc, b.name
  `);
  const number = (value: unknown) => Number(value ?? 0);
  return rows
    .map((row) => ({
      id: String(row.id), name: String(row.name), open: Boolean(row.open),
      students: number(row.students), enquiries: number(row.enquiries), admissions: number(row.admissions),
      collected: number(row.collected), collectedBefore: number(row.collectedBefore), overdue: number(row.overdue),
      present: number(row.present), marked: number(row.marked),
    }))
    // A closed branch stays in view only while money is still coming in or owed.
    .filter((row) => row.open || row.collected > 0 || row.overdue > 0);
}
