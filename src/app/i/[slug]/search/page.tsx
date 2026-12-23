import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import Link from "next/link";
import { contains, readText, Search } from "@/components/list-tools";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireInstitute } from "@/lib/access";

export const metadata: Metadata = { title: "Search" };

const MOST = 10;
type Found = { kind: string; id: string; title: string; note: string | null; path: string };

export default async function SearchPage({ params, searchParams }: PageProps<"/i/[slug]/search">) {
  const { slug } = await params;
  const { user, institute, isStaff, can } = await requireInstitute(slug);
  const text = readText((await searchParams).q);
  const like = contains(text);
  // Phone numbers are typed with and without spaces and a country code.
  const digits = text.replace(/\D/g, "");
  const phone = digits.length >= 4 ? `%${digits.slice(-10)}%` : null;
  const byPhone = (column: string) => sql`regexp_replace(${sql.raw(column)}, '\\D', '', 'g') like ${phone}::text`;

  // The database leaves out every row the person may not see, so one query serves everyone.
  const rows = text.length < 2 ? [] : await asUser(user.id, async (tx) => {
    const { rows } = await tx.execute<Found>(sql`
      select * from (
        (select 'Students' as kind, a.id, a.name as title, a.admission_no || ', ' || c.name as note, 'admissions/' || a.id as path
          from admissions a join courses c on c.id = a.course_id
          where ${can("admissions")} and a.institute_id = ${institute.id} and (a.name ilike ${like} or a.admission_no ilike ${like} or a.email ilike ${like} or ${byPhone("a.phone")})
          order by a.left_on is not null, a.name limit ${MOST})
        union all
        (select 'Students in batches', r.membership_id, r.name, b.name, 'batches/' || r.batch_id || '/students/' || r.membership_id
          from batch_roster r join batches b on b.id = r.batch_id
          where ${isStaff} and r.institute_id = ${institute.id} and r.role = 'student' and r.name ilike ${like} and r.batch_id in (select app_private.led_batches())
          order by r.name, b.name limit ${MOST})
        union all
        (select 'Enquiries', e.id, e.name, e.phone, 'enquiries/' || e.id from enquiries e
          where ${can("enquiries")} and e.institute_id = ${institute.id} and (e.name ilike ${like} or e.email ilike ${like} or ${byPhone("e.phone")})
          order by e.created_at desc limit ${MOST})
        union all
        (select 'Batches', b.id, b.name, c.name, 'batches/' || b.id from batches b join courses c on c.id = b.course_id
          where b.institute_id = ${institute.id} and (b.name ilike ${like} or c.name ilike ${like}) order by b.is_active desc, b.name limit ${MOST})
        union all
        (select 'Courses', c.id, c.name, null, 'courses/' || c.id from courses c
          where ${isStaff} and c.institute_id = ${institute.id} and c.name ilike ${like} order by c.is_active desc, c.name limit ${MOST})
        union all
        (select 'Topics', t.id, t.name, s.name, 'courses/subjects/' || s.id from topics t join subjects s on s.id = t.subject_id
          where ${isStaff} and t.institute_id = ${institute.id} and t.is_active and t.name ilike ${like} order by t.name limit ${MOST})
        union all
        (select 'Notes', n.id, n.title, b.name, case when n.body is not null then 'notes/' || n.id when n.file_name is not null then 'notes/' || n.id || '/file' else 'batches/' || n.batch_id end
          from batch_notes n join batches b on b.id = n.batch_id
          where n.institute_id = ${institute.id} and n.is_active and (n.title ilike ${like} or n.body ilike ${like}) order by n.created_at desc limit ${MOST})
        union all
        (select 'Assignments', w.id, w.name, b.name, 'assignments/' || w.id from assignments w join batches b on b.id = w.batch_id
          where w.institute_id = ${institute.id} and w.is_active and w.name ilike ${like} order by w.due_at desc limit ${MOST})
        union all
        (select 'Quizzes and exams', q.id, q.name, b.name, 'quizzes/' || q.id from quizzes q join batches b on b.id = q.batch_id
          where q.institute_id = ${institute.id} and q.is_active and q.name ilike ${like} order by q.opens_at desc limit ${MOST})
        union all
        (select 'Planned classes', l.id, l.name, b.name, 'live/' || l.id from live_classes l join batches b on b.id = l.batch_id
          where l.institute_id = ${institute.id} and l.is_active and l.name ilike ${like} order by l.starts_at desc limit ${MOST})
        union all
        (select 'Notices', n.id, n.title, null, 'notices' from notices n
          where n.institute_id = ${institute.id} and n.is_active and (n.title ilike ${like} or n.body ilike ${like}) order by n.created_at desc limit ${MOST})
      ) found
    `);
    return rows;
  });
  const groups = [...Map.groupBy(rows, (row) => row.kind)];

  return (
    <>
      <PageTitle title="Search" />
      <Search label={isStaff ? "A name, phone number, batch, topic or note" : "A batch, note, assignment or quiz"} value={text} />
      {text.length === 1 && <p>Type at least 2 letters.</p>}
      {text.length > 1 && groups.length === 0 && <Card>Nothing was found for “{text}”.</Card>}
      <div className="grid items-start gap-6 md:grid-cols-2">
        {groups.map(([kind, list]) => (
          <Card key={kind}>
            <h2 className="mb-1 text-lg font-bold">{kind}</h2>
            <ul className="divide-y divide-stone-200">
              {list.map((row) => (
                <li key={row.path + row.id} className="py-2">
                  {/* A file is not a page, so the browser opens it itself. */}
                  {row.path.endsWith("/file")
                    ? <a href={`/i/${slug}/${row.path}`} target="_blank" className="inline-flex min-h-8 items-center break-words text-teal-800 underline">{row.title}</a>
                    : <Link href={`/i/${slug}/${row.path}`} className="inline-flex min-h-8 items-center break-words text-teal-800 underline">{row.title}</Link>}
                  {row.note && <p className="text-sm text-stone-600">{row.note}</p>}
                </li>
              ))}
            </ul>
            {list.length === MOST && <p className="mt-2 text-sm text-stone-600">Only the first {MOST} are shown. Type more to find others.</p>}
          </Card>
        ))}
      </div>
    </>
  );
}
