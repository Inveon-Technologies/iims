import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FieldError, FormField } from "@/components/action-form";
import { ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, memberDirectory, staffPay } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { moneyInput } from "@/lib/money";
import { roleLabels } from "@/lib/roles";
import { savePay } from "../../actions";

export const metadata: Metadata = { title: "Set the salary" };

const rate = (paise = 0) => (paise > 0 ? moneyInput(paise) : "");

export default async function SetPayPage({ params }: PageProps<"/i/[slug]/salaries/pay/[membershipId]">) {
  const { slug, membershipId } = await params;
  const { user, institute, isOwner } = await requireArea(slug, "salaries");
  requireId(membershipId);
  const { person, pay, branchList } = await asUser(user.id, async (tx) => ({
    person: (
      await tx.select().from(memberDirectory).where(and(eq(memberDirectory.id, membershipId), eq(memberDirectory.instituteId, institute.id)))
    )[0],
    pay: (await tx.select().from(staffPay).where(eq(staffPay.membershipId, membershipId)))[0],
    branchList: await tx
      .select({ id: branches.id, name: branches.name, isActive: branches.isActive })
      .from(branches)
      .where(eq(branches.instituteId, institute.id))
      .orderBy(asc(branches.name)),
  }));
  // The owner pays branch admins, and people who work for every branch.
  if (!person || !(["teacher", "team"].includes(person.role) || person.role === "branch_admin")) notFound();
  if (!isOwner && (!person.branchId || person.role === "branch_admin")) notFound();
  const share = new Map((pay?.shares ?? [{ branch_id: person.branchId ?? branchList[0]?.id ?? "", percent: 100 }]).map((item) => [item.branch_id, item.percent]));
  const home = person.branchId ?? [...share.keys()][0];
  const isShared = [...share.keys()].some((id) => id !== home);
  const choices = branchList.filter((branch) => branch.isActive || share.has(branch.id));
  const homeName = branchList.find((branch) => branch.id === home)?.name;

  return (
    <>
      <PageTitle title={person.name}>
        <ButtonLink href={`/i/${slug}/salaries/pay`} variant="secondary">Everyone</ButtonLink>
      </PageTitle>
      <Card className="max-w-2xl">
        <p className="mb-4 text-stone-700">
          {roleLabels[person.role]} in {person.branchId ? homeName : "all branches"}. A change counts for salaries that you prepare from now on.
        </p>
        {isShared && !isOwner ? (
          <Notice tone="info">The owner has divided this salary between branches, so only the owner can change it.</Notice>
        ) : (
          <ActionForm action={savePay.bind(null, slug, membershipId)} submit="Save">
            <p className="text-sm text-stone-600">
              Fill in one or more. They are added together. Leave all of them empty when no salary should be prepared any more.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Monthly salary (₹)" name="monthly" inputMode="decimal" defaultValue={rate(pay?.monthlyPaise)} hint="Leave without pay is taken off" />
              <FormField label="For each hour (₹)" name="hour" inputMode="decimal" defaultValue={rate(pay?.hourPaise)} hint="From approved start and finish times" />
              <FormField label="For each class (₹)" name="class" inputMode="decimal" defaultValue={rate(pay?.classPaise)} hint="Classes whose attendance they finished" />
              <FormField label="Share of fees (%)" name="fees" inputMode="decimal" defaultValue={pay?.feePercent || ""} hint="Of what students of their batches paid in the month, without GST" />
            </div>
            {isOwner && choices.length > 1 ? (
              <fieldset className="border-t border-stone-200 pt-4">
                <legend className="float-left w-full font-semibold">Which branches pay it?</legend>
                <p className="mb-3 clear-both text-sm text-stone-600">
                  Enter the part of each branch in percent. {person.branchId ? homeName : "The first branch"} hands out the money and the slip, and every branch sees its own part.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {choices.map((branch) => (
                    <FormField
                      key={branch.id} label={`${branch.name} (%)`} name={`share_${branch.id}`} inputMode="decimal"
                      defaultValue={share.get(branch.id) ?? ""}
                    />
                  ))}
                </div>
                <FieldError name="shares" />
              </fieldset>
            ) : (
              <>
                <input type="hidden" name={`share_${home}`} value="100" />
                <FieldError name="shares" />
              </>
            )}
          </ActionForm>
        )}
      </Card>
    </>
  );
}
