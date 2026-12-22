import { FormCheckbox, FormField, FormSelect, FormTextArea } from "./action-form";

type Values = { name: string; phone: string; email: string | null; courseId: string | null; message: string | null; offersOk: boolean };

export function EnquiryFields({ courses, enquiry, messageLabel, offersLabel }: {
  courses: { id: string; name: string }[];
  enquiry?: Values;
  messageLabel: string;
  offersLabel: string;
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Name" name="name" required maxLength={120} autoComplete="name" defaultValue={enquiry?.name} />
        <FormField label="Phone" name="phone" type="tel" required maxLength={20} autoComplete="tel" defaultValue={enquiry?.phone} />
        <FormField label="Email (optional)" name="email" type="email" autoComplete="email" defaultValue={enquiry?.email ?? ""} />
        {courses.length > 0 && (
          <FormSelect label="Course" name="courseId" defaultValue={enquiry?.courseId ?? ""}>
            <option value="">Not decided yet</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>{course.name}</option>
            ))}
          </FormSelect>
        )}
      </div>
      <FormTextArea label={messageLabel} name="message" maxLength={1000} rows={3} defaultValue={enquiry?.message ?? ""} />
      <FormCheckbox label={offersLabel} name="offersOk" defaultChecked={enquiry?.offersOk} />
    </>
  );
}
