import { FormCheckbox, FormField, FormTextArea } from "./action-form";

type Values = { name: string; details: string | null; startsOn: string; endsOn: string; onForm: boolean };

export function OfferFields({ offer, date }: { offer?: Values; date: string }) {
  return (
    <>
      <FormField label="Offer" name="name" required maxLength={120} defaultValue={offer?.name} hint="One line, such as 10% off when you join before 31 January" />
      <FormTextArea label="Details (optional)" name="details" maxLength={1000} rows={3} defaultValue={offer?.details ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="From" name="startsOn" type="date" required defaultValue={offer?.startsOn ?? date} />
        <FormField label="Until" name="endsOn" type="date" required defaultValue={offer?.endsOn} />
      </div>
      <FormCheckbox label="Show it on the enquiry forms" name="onForm" defaultChecked={offer?.onForm ?? true} />
    </>
  );
}
