import type { Criterion } from "@/db/schema";
import { CriteriaFields } from "./criteria";
import { FormCheckbox, FormField, FormSelect, FormTextArea } from "./action-form";

export function AssignmentFields({ values, topics, hasAssistant }: {
  hasAssistant: boolean;
  values: {
    name?: string; topicId?: string | null; instructions?: string | null; guide?: string | null;
    criteria?: Criterion[]; autoReturn?: boolean; maxMarks: number; dueDay: string; dueTime: string; allowLate: boolean;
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
      <CriteriaFields criteria={values.criteria ?? []} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Hand in by" name="dueDay" type="date" required defaultValue={values.dueDay} />
        <FormField label="Time" name="dueTime" type="time" required defaultValue={values.dueTime} />
        <FormField label="Highest marks" name="maxMarks" type="number" min={1} max={1000} required defaultValue={values.maxMarks} hint="Added up from the criteria when you use them" />
        <FormSelect label="Topic" name="topicId" defaultValue={values.topicId ?? ""}>
          <option value="">Whole course</option>
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>{topic.name}</option>
          ))}
        </FormSelect>
      </div>
      <FormCheckbox label="Accept work after this time, and show that it is late" name="allowLate" defaultChecked={values.allowLate} />
      {(hasAssistant || values.autoReturn) && (
        <div>
          <FormCheckbox label="Let the AI assistant return work without me when it is sure" name="autoReturn" defaultChecked={values.autoReturn ?? false} />
          <p className="text-sm text-stone-600">
            It marks each piece of work soon after it is handed in, and students see that AI marked it. You get what it is not sure about. It can be
            wrong, so use this for practice rather than for results that count, and look at some of its marks. You can change them any time.
          </p>
        </div>
      )}
    </>
  );
}
