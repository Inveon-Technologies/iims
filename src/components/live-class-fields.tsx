import { FormCheckbox, FormField, FormTextArea } from "./action-form";

export function LiveClassFields({ values, isNew = false }: {
  values: {
    name?: string; note?: string | null; day: string; startTime: string; endTime: string; isOnline: boolean; link?: string | null;
    recordingLink?: string | null;
  };
  isNew?: boolean;
}) {
  return (
    <>
      <FormField label="Title" name="name" required maxLength={200} defaultValue={values.name} />
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Day" name="day" type="date" required defaultValue={values.day} />
        <FormField label="Starts at" name="startTime" type="time" required defaultValue={values.startTime} />
        <FormField label="Ends at" name="endTime" type="time" required defaultValue={values.endTime} />
      </div>
      <FormCheckbox label="This class is online" name="isOnline" defaultChecked={values.isOnline} />
      <FormField
        label="Link of the online class" name="link" type="url" maxLength={2000} defaultValue={values.link ?? ""}
        hint="From Zoom, Google Meet or any other service. Students get it by pressing Join, from 15 minutes before the start."
      />
      {isNew ? (
        <FormField
          label="Repeat for this many weeks" name="weeks" type="number" min={1} max={26} required defaultValue={1}
          hint="With 4, the same class is planned on this weekday four times."
        />
      ) : (
        <FormField
          label="Link of the recording" name="recordingLink" type="url" maxLength={2000} defaultValue={values.recordingLink ?? ""}
          hint="For example from Google Drive, YouTube or Zoom. Make sure that everyone with the link can watch it."
        />
      )}
      <FormTextArea label="Note for the students" name="note" maxLength={2000} defaultValue={values.note ?? ""} />
    </>
  );
}
