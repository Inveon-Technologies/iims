import type { Metadata } from "next";
import { Tag } from "lucide-react";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { EnquiryFields } from "@/components/enquiry-fields";
import { PublicShell } from "@/components/public-shell";
import { Card } from "@/components/ui";
import { formatDay } from "@/lib/dates";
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
      {form.offers.length > 0 && (
        <section aria-label="Offers" className="mb-6 space-y-3">
          {form.offers.map((offer, index) => (
            <div key={index} className="rounded-2xl border border-marigold-200 bg-marigold-100 p-4">
              <p className="flex items-start gap-2 font-bold"><Tag aria-hidden className="mt-1 size-4 shrink-0" />{offer.name}</p>
              {offer.details && <p className="mt-1 break-words whitespace-pre-line">{offer.details}</p>}
              <p className="mt-1 text-sm text-stone-700">{offer.course && !form.course_name ? `For ${offer.course}, until ` : "Until "}{formatDay(offer.ends_on)}</p>
            </div>
          ))}
        </section>
      )}
      <Card>
        <ActionForm action={sendEnquiry.bind(null, code, fromQr)} submit="Send enquiry">
          <EnquiryFields courses={form.courses} messageLabel="Your question (optional)" offersLabel="Send me offers by email and WhatsApp. I can stop them at any time." />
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
