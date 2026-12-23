import type { QuizMode } from "@/db/schema";
import { FormCheckbox, FormField, FormTextArea } from "./action-form";

export function QuizFields({ mode, values }: {
  mode: QuizMode;
  values: {
    name?: string; instructions?: string | null; openDay: string; openTime: string; closeDay?: string; closeTime?: string;
    minutes?: number | null; wrongMarks?: number; paperMarks?: number | null; shuffle?: boolean; autoRelease?: boolean; draw?: number | null;
  };
}) {
  const isOnline = mode === "online";
  return (
    <>
      <FormField label="Title" name="name" required maxLength={200} defaultValue={values.name} />
      <FormTextArea label={isOnline ? "Instructions" : "What to prepare"} name="instructions" maxLength={5000} defaultValue={values.instructions ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={isOnline ? "Opens on" : "Exam day"} name="openDay" type="date" required defaultValue={values.openDay} />
        <FormField label={isOnline ? "Opens at" : "Exam starts at"} name="openTime" type="time" required defaultValue={values.openTime} />
        {isOnline ? (
          <>
            <FormField label="Closes on" name="closeDay" type="date" required defaultValue={values.closeDay} />
            <FormField label="Closes at" name="closeTime" type="time" required defaultValue={values.closeTime} />
            <FormField
              label="Minutes for each student" name="minutes" type="number" min={1} max={600} defaultValue={values.minutes ?? ""}
              hint="Counted from the moment the student starts. Leave empty for no limit before it closes."
            />
            <FormField
              label="Marks taken away for a wrong answer" name="wrongMarks" inputMode="decimal" defaultValue={values.wrongMarks || ""}
              hint="Leave empty for none. Empty and written answers never lose marks."
            />
            <FormField
              label="Questions for each student" name="draw" type="number" min={1} max={200} defaultValue={values.draw ?? ""}
              hint="For example 20 out of 50, different for each student. Leave empty to give everyone all questions."
            />
          </>
        ) : (
          <FormField label="Highest marks" name="paperMarks" type="number" min={1} max={1000} required defaultValue={values.paperMarks ?? 100} />
        )}
      </div>
      {isOnline && (
        <div>
          <FormCheckbox label="Show the questions in a different order to each student" name="shuffle" defaultChecked={values.shuffle ?? true} />
          <FormCheckbox label="Show results and right answers by itself when it closes" name="autoRelease" defaultChecked={values.autoRelease ?? true} />
        </div>
      )}
    </>
  );
}
