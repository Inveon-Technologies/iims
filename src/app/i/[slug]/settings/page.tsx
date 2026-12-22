import type { Metadata } from "next";
import { ActionForm, FieldError, FormField } from "@/components/action-form";
import { Card, PageTitle } from "@/components/ui";
import { requireOwner } from "@/lib/access";
import { weekdays } from "@/lib/roles";
import { SettingsTabs } from "./tabs";
import { updateInstitute } from "./actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/i/[slug]/settings">) {
  const { slug } = await params;
  const { institute } = await requireOwner(slug);
  return (
    <>
      <PageTitle title="Settings" />
      <SettingsTabs slug={slug} current="institute" />
      <Card>
        <ActionForm action={updateInstitute.bind(null, slug)} submit="Save settings">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Institute name" name="name" required maxLength={120} defaultValue={institute.name} />
            <FormField label="Phone" name="phone" type="tel" defaultValue={institute.phone ?? ""} />
            <FormField label="Contact email" name="email" type="email" defaultValue={institute.email ?? ""} />
            <FormField label="Address" name="address" maxLength={500} defaultValue={institute.address ?? ""} />
            <FormField label="Colour" name="brandColor" type="color" defaultValue={institute.brandColor} />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Working days</legend>
            <div className="flex flex-wrap gap-x-5">
              {weekdays.map((label, index) => (
                <label key={label} className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    name="workingDays"
                    value={index + 1}
                    defaultChecked={institute.workingDays.includes(index + 1)}
                    className="size-5 accent-teal-700"
                  />
                  {label}
                </label>
              ))}
            </div>
            <FieldError name="workingDays" />
          </fieldset>
        </ActionForm>
      </Card>
    </>
  );
}
