import { FormCheckbox, FormField } from "./action-form";

type Values = {
  name: string;
  phone: string;
  email: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  emailOk?: boolean;
  whatsappOk?: boolean;
  birthDate?: string | null;
  consentBy?: string | null;
  consentHow?: string | null;
  consentOn?: string | null;
};

export function StudentFields({ student, emailLocked = false }: { student?: Values; emailLocked?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField label="Student name" name="name" required maxLength={120} defaultValue={student?.name} />
      <FormField label="Phone" name="phone" type="tel" required maxLength={20} defaultValue={student?.phone} />
      <FormField
        label="Email"
        name="email"
        type="email"
        readOnly={emailLocked}
        defaultValue={student?.email ?? ""}
        hint={emailLocked ? "The student signs in with this email" : "The student needs an email to sign in. You can add it later."}
      />
      <FormField label="Date of birth" name="birthDate" type="date" defaultValue={student?.birthDate ?? ""} hint="Needed only to know who is under 18" />
      <FormField label="Parent or guardian" name="guardianName" maxLength={120} defaultValue={student?.guardianName ?? ""} />
      <FormField
        label="Parent's phone"
        name="guardianPhone"
        type="tel"
        maxLength={20}
        defaultValue={student?.guardianPhone ?? ""}
      />
      <details className="sm:col-span-2" open={Boolean(student?.consentOn)}>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800">Consent of a parent, for a student under 18</summary>
        <div className="mt-2 grid gap-4 sm:grid-cols-3">
          <FormField label="Who agreed" name="consentBy" maxLength={120} defaultValue={student?.consentBy ?? ""} />
          <FormField label="How" name="consentHow" maxLength={200} placeholder="Signed form" defaultValue={student?.consentHow ?? ""} />
          <FormField label="On" name="consentOn" type="date" defaultValue={student?.consentOn ?? ""} />
        </div>
      </details>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-medium">Reminders about fees and missed classes</legend>
        <FormCheckbox label="Send them by email" name="emailOk" defaultChecked={student?.emailOk ?? true} />
        <FormCheckbox
          label="They agreed to WhatsApp messages from the institute"
          name="whatsappOk"
          defaultChecked={student?.whatsappOk ?? false}
        />
        <p className="text-sm text-stone-600">WhatsApp messages go to the parent&apos;s phone if you entered one.</p>
      </fieldset>
    </div>
  );
}
