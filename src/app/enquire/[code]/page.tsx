import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { EnquiryFields } from "@/components/enquiry-fields";
import { PublicShell } from "@/components/public-shell";
import { Card } from "@/components/ui";
import { findPublicForm } from "@/lib/public-form";
import { sendEnquiry } from "./actions";

export async function generateMetadata({ params }: PageProps<"/enquire/[code]">): Promise<Metadata> {
  const form = await findPublicForm((await params).code);
  return { title: form ? `Enquire at ${form.institute_name}` : "Form not found" };
}

export default async function EnquirePage({ params, searchParams }: PageProps<"/enquire/[code]">) {
  const { code } = await params;
  const form = await findPublicForm(code);
  if (!form) notFound();
  const fromQr = (await searchParams).from === "qr";

  return (
    <PublicShell form={form} title={form.course_name ? `Ask about ${form.course_name}` : "Send an enquiry"}>
      <Card>
        <ActionForm action={sendEnquiry.bind(null, code, fromQr)} submit="Send enquiry">
          <EnquiryFields courses={form.courses} messageLabel="Your question (optional)" />
          <div aria-hidden className="absolute -left-[9999px]">
            <label>
              Leave this empty
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <p className="text-sm text-stone-600">
            {form.institute_name} will use these details to contact you about this enquiry.
          </p>
        </ActionForm>
      </Card>
    </PublicShell>
  );
}
