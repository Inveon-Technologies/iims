import { FormCheckbox, FormField, FormSelect, FormTextArea } from "./action-form";

export function AssignmentFields({ values, topics }: {
  values: {
    name?: string; topicId?: string | null; instructions?: string | null; guide?: string | null;
    maxMarks: number; dueDay: string; dueTime: string; allowLate: boolean;
  };
  topics: { id: string; name: string }[];
}) {
  return (
    <>
      <FormField label="Title" name="name" required maxLength={200} defaultValue={values.name} />
      <FormTextArea
        label="What to do" name="instructions" rows={6} maxLength={5000} defaultValue={values.instructions ?? ""}
        hint="You can add files with the questions in the next step."
      />
      <FormTextArea
        label="Marking guide" name="guide" maxLength={5000} defaultValue={values.guide ?? ""}
        hint="For example the marks for each question. Students never see this."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Hand in by" name="dueDay" type="date" required defaultValue={values.dueDay} />
        <FormField label="Time" name="dueTime" type="time" required defaultValue={values.dueTime} />
        <FormField label="Highest marks" name="maxMarks" type="number" min={1} max={1000} required defaultValue={values.maxMarks} />
        <FormSelect label="Topic" name="topicId" defaultValue={values.topicId ?? ""}>
          <option value="">Whole course</option>
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>{topic.name}</option>
          ))}
        </FormSelect>
      </div>
      <FormCheckbox label="Accept work after this time, and show that it is late" name="allowLate" defaultChecked={values.allowLate} />
    </>
  );
}
