import type { Metadata } from "next";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import Link from "next/link";
import { contains, PAGE_SIZE, Pages, readPage, readText, Search } from "@/components/list-tools";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { admissions, branches, courses } from "@/db/schema";
import { requireManager } from "@/lib/access";
import { phoneSearch } from "@/lib/enquiries";
import { formatDay } from "@/lib/teaching";

export const metadata: Metadata = { title: "Admissions" };

export default async function AdmissionsPage({ params, searchParams }: PageProps<"/i/[slug]/admissions">) {
  const { slug } = await params;
  const { user, institute } = await requireManager(slug);
  const query = await searchParams;
  const search = readText(query.q);
  const page = readPage(query.page);
  const digits = phoneSearch(search);
  const rows = await asUser(user.id, (tx) =>
    tx
      .select({ admission: admissions, course: courses.name, branch: branches.name })
      .from(admissions)
      .innerJoin(courses, eq(courses.id, admissions.courseId))
      .innerJoin(branches, eq(branches.id, admissions.branchId))
      .where(
        and(
          eq(admissions.instituteId, institute.id),
          search
            ? or(
                ilike(admissions.name, contains(search)),
                ilike(admissions.admissionNo, contains(search)),
                digits.length >= 4
                  ? sql`regexp_replace(${admissions.phone}, '\\D', '', 'g') like ${contains(digits)}`
                  : undefined,
              )
            : undefined,
        ),
      )
      .orderBy(desc(admissions.createdAt))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  );

  return (
    <>
      <PageTitle title="Admissions">
        <ButtonLink href={`/i/${slug}/admissions/new`}>Admit a student</ButtonLink>
      </PageTitle>
      <Search label="Search by name, number or phone" value={search} />
      <Card>
        {rows.length === 0 && <p>{search ? "Nobody matches this search." : "No admissions yet."}</p>}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map(({ admission, course, branch }) => (
            <li key={admission.id} className="py-3">
              <Link href={`/i/${slug}/admissions/${admission.id}`} className="font-medium underline">
                {admission.name}
              </Link>{" "}
              {!admission.membershipId && <Badge muted>No login yet</Badge>}
              <p className="text-sm text-stone-600">
                {admission.admissionNo}. {course}, {branch}. Admitted on {formatDay(admission.admittedOn)}
              </p>
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={search ? { q: search } : {}} />
    </>
  );
}
