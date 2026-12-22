import { FormField, FormWeekdays } from "./action-form";

type BatchValues = {
  name: string;
  startsOn: string;
  endsOn: string | null;
  weekdays: number[];
  startsAt: string;
  endsAt: string;
  room: string | null;
  onlineLink: string | null;
};

export function BatchFields({ batch }: { batch: Partial<BatchValues> & Pick<BatchValues, "weekdays" | "startsOn"> }) {
  return (
    <>
      <FormField
        label="Batch name"
        name="name"
        required
        maxLength={120}
        defaultValue={batch.name}
        hint="For example Python January morning"
      />
      <FormWeekdays legend="Class days" name="weekdays" defaultValue={batch.weekdays} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Class starts at" name="startsAt" type="time" required defaultValue={batch.startsAt?.slice(0, 5)} />
        <FormField label="Class ends at" name="endsAt" type="time" required defaultValue={batch.endsAt?.slice(0, 5)} />
        <FormField label="First day" name="startsOn" type="date" required defaultValue={batch.startsOn} />
        <FormField label="Last day" name="endsOn" type="date" defaultValue={batch.endsOn ?? ""} hint="Leave empty if not decided" />
        <FormField label="Room" name="room" maxLength={120} defaultValue={batch.room ?? ""} />
        <FormField
          label="Online class link"
          name="onlineLink"
          type="url"
          placeholder="https://"
          defaultValue={batch.onlineLink ?? ""}
        />
      </div>
    </>
  );
}
