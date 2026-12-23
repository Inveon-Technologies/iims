import type { Metadata } from "next";
import { and, asc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { Badge, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, memberDirectory, staffPay } from "@/db/schema";
import { requireArea } from "@/lib/access";
import { formatMoney } from "@/lib/money";
import { roleLabels } from "@/lib/roles";
import { SalaryTabs } from "../tabs";

export const metadata: Metadata = { title: "Pay and splits" };

export default async function PayPage({ params }: PageProps<"/i/[slug]/salaries/pay">) {
  const { slug } = await params;
  const { user, institute, isOwner } = await requireArea(slug, "salaries");
  const { people, pay, branchName } = await asUser(user.id, async (tx) => ({
    people: await tx
      .select()
      .from(memberDirectory)
      .where(and(eq(memberDirectory.instituteId, institute.id), inArray(memberDirectory.role, isOwner ? ["teacher", "team", "branch_admin"] : ["teacher", "team"])))
      .orderBy(asc(memberDirectory.name)),
    pay: await tx.select().from(staffPay).where(eq(staffPay.instituteId, institute.id)),
    branchName: new Map(
      (await tx.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.instituteId, institute.id)))
        .map((branch) => [branch.id, branch.name]),
    ),
  }));
  const byMember = new Map(pay.map((item) => [item.membershipId, item]));
  const byUser = new Map(pay.map((item) => [item.userId, item]));

  return (
    <>
      <PageTitle title="Salaries" />
      <SalaryTabs slug={slug} current="pay" />
      <Card>
        {people.length === 0 && <p>Nobody to pay yet. Invite teachers on the People page.</p>}
        <ul className="divide-y divide-stone-200">
          {people.map((person) => {
            const own = byMember.get(person.id);
            const elsewhere = !own && byUser.get(person.userId);
            return (
              <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div>
                  <p className="font-medium">
                    {person.name} {person.status === "suspended" && <Badge muted>Access stopped</Badge>}
                  </p>
                  <p className="text-sm text-stone-600">
                    {roleLabels[person.role]}, {branchName.get(person.branchId ?? "")}
                    {own && own.shares.length > 1 && `. Shared: ${own.shares.map((share) => `${branchName.get(share.branch_id)} ${share.percent}%`).join(", ")}`}
                  </p>
                </div>
                {elsewhere ? (
                  <p className="text-sm text-stone-600">Paid by {branchName.get(elsewhere.branchId)}</p>
                ) : (
                  <p className="flex items-center gap-4">
                    <span className={own?.monthlyPaise ? "font-medium tabular-nums" : "text-sm text-stone-600"}>
                      {own?.monthlyPaise ? `${formatMoney(own.monthlyPaise)} a month` : "No salary set"}
                    </span>
                    <Link href={`/i/${slug}/salaries/pay/${person.id}`} aria-label={`Set the salary of ${person.name}`} className="inline-flex min-h-11 items-center text-sm text-teal-800 underline">
                      {own ? "Change" : "Set"}
                    </Link>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}
