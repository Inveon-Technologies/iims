import { FormCheckbox, FormField } from "./action-form";

type Values = {
  name: string;
  phone: string;
  email: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  emailOk?: boolean;
  whatsappOk?: boolean;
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
      <span className="hidden sm:block" />
      <FormField label="Parent or guardian" name="guardianName" maxLength={120} defaultValue={student?.guardianName ?? ""} />
      <FormField
        label="Parent's phone"
        name="guardianPhone"
        type="tel"
        maxLength={20}
        defaultValue={student?.guardianPhone ?? ""}
      />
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
