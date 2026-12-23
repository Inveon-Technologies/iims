import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { ActionForm, FieldError, FormCheckbox, FormField } from "@/components/action-form";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, taxSettings } from "@/db/schema";
import { requireOwner } from "@/lib/access";
import { saveTax } from "../actions";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "GST" };

export default async function TaxPage({ params }: PageProps<"/i/[slug]/settings/tax">) {
  const { slug } = await params;
  const { user, institute } = await requireOwner(slug);
  const { settings, list } = await asUser(user.id, async (tx) => ({
    settings: (await tx.select().from(taxSettings).where(eq(taxSettings.instituteId, institute.id)))[0],
    list: await tx.select({ id: branches.id, name: branches.name, gstin: branches.gstin }).from(branches)
      .where(eq(branches.instituteId, institute.id)).orderBy(asc(branches.name)),
  }));
  return (
    <>
      <PageTitle title="Settings" />
      <SettingsTabs slug={slug} current="tax" />
      <Card className="max-w-2xl">
        <h2 className="mb-1 text-lg font-bold">GST on receipts</h2>
        <p className="mb-4 text-stone-700">
          Turn this on only if the institute is registered for GST. Your fees stay the same and count as including GST. Each new receipt
          becomes a tax invoice that shows how much of the payment is tax. Earlier receipts do not change. Ask your accountant which
          rate and code are right for your courses.
        </p>
        <ActionForm action={saveTax.bind(null, slug)} submit="Save GST">
          <FormCheckbox label="Show GST on new receipts" name="isOn" defaultChecked={settings?.isOn} />
          <FieldError name="isOn" />
          <FormField label="Registered name" name="legalName" required maxLength={200} defaultValue={settings?.legalName ?? institute.name} hint="As on the GST certificate" />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="GST rate (%)" name="rate" inputMode="decimal" required defaultValue={settings?.rate ?? 18} />
            <FormField label="Service code (SAC)" name="sac" inputMode="numeric" required maxLength={8} defaultValue={settings?.sac ?? "999293"} />
          </div>
          <fieldset className="space-y-4 border-t border-stone-200 pt-4">
            <legend className="sr-only">GST numbers</legend>
            <p className="text-sm text-stone-600">Branches in the same state share one number. Receipts of a branch without a number show no GST.</p>
            {list.map((branch) => (
              <FormField key={branch.id} label={`GST number of ${branch.name}`} name={`gstin_${branch.id}`} maxLength={20} autoCapitalize="characters" defaultValue={branch.gstin ?? ""} />
            ))}
          </fieldset>
        </ActionForm>
      </Card>
    </>
  );
}
