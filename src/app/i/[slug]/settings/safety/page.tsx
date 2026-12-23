import type { Metadata } from "next";
import { ActionForm, FormCheckbox, FormField } from "@/components/action-form";
import { Card, PageTitle } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { saveSafety } from "../actions";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Sign-in rules" };

export default async function SafetyPage({ params }: PageProps<"/i/[slug]/settings/safety">) {
  const { slug } = await params;
  const { institute } = await requireOwner(slug);
  return (
    <>
      <PageTitle title="Settings" />
      <SettingsTabs slug={slug} current="safety" />
      <Card className="max-w-2xl">
        <h2 className="mb-4 text-lg font-bold">Sign-in rules</h2>
        <ActionForm action={saveSafety.bind(null, slug)} submit="Save rules">
          <div>
            <FormCheckbox label="Owners, branch admins and team members must sign in with two steps" name="staffTwoStep" defaultChecked={institute.staffTwoStep} />
            <p className="text-sm text-stone-600">
              They need an app on their phone that shows a code. Until they have set it up, they cannot open the institute. This includes you.
            </p>
          </div>
          <FormField
            label="Devices for each student" name="studentDevices" type="number" min={1} max={10} defaultValue={institute.studentDevices ?? ""}
            hint="Leave empty for no limit. A new sign-in signs out the device that was signed in longest ago, so a login is not shared among friends."
          />
        </ActionForm>
      </Card>
    </>
  );
}
