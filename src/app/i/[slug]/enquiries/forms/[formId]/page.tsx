import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { renderSVG } from "uqr";
import { PrintButton } from "@/components/print-button";
import { Badge, Button, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { branches, courses, enquiryForms } from "@/db/schema";
import { requireId, requireArea } from "@/lib/access";
import { env } from "@/lib/env";
import { setFormActive } from "../../actions";

export const metadata: Metadata = { title: "Enquiry form" };

export default async function FormPage({ params }: PageProps<"/i/[slug]/enquiries/forms/[formId]">) {
  const { slug, formId } = await params;
  const { user, institute } = await requireArea(slug, "enquiries");
  requireId(formId);
  const [found] = await asUser(user.id, (tx) =>
    tx
      .select({ form: enquiryForms, branch: branches.name, course: courses.name })
      .from(enquiryForms)
      .innerJoin(branches, eq(branches.id, enquiryForms.branchId))
      .leftJoin(courses, eq(courses.id, enquiryForms.courseId))
      .where(and(eq(enquiryForms.id, formId), eq(enquiryForms.instituteId, institute.id))),
  );
  if (!found) notFound();
  const { form, branch, course } = found;
  const link = `${env().APP_URL}/enquire/${form.code}`;

  const html = `<form method="post" action="${env().APP_URL}/api/enquiry/${form.code}">
  <input name="name" placeholder="Name" required>
  <input name="phone" placeholder="Phone" required>
  <input name="email" type="email" placeholder="Email">
  <input name="course" placeholder="Course">
  <textarea name="message" placeholder="Message"></textarea>
  <button>Send</button>
</form>`;

  return (
    <>
      <div className="print:hidden">
        <PageTitle title={form.name}>{!form.isActive && <Badge muted>Closed</Badge>}</PageTitle>
      </div>
      <div className="grid items-start gap-6 sm:grid-cols-2 print:block">
        <Card className="text-center print:border-0">
          <p className="text-xl font-semibold print:text-4xl">{institute.name}</p>
          <p className="mt-1 print:mt-3 print:text-2xl">{course ?? "Courses"} at {branch}</p>
          <div
            role="img"
            aria-label="QR code that opens the enquiry form"
            className="mx-auto my-4 max-w-64 print:my-10 print:max-w-md"
            // The code is drawn from our own link, so it holds nothing typed by anyone.
            dangerouslySetInnerHTML={{ __html: renderSVG(`${link}?from=qr`, { border: 2 }) }}
          />
          <p className="print:text-2xl">Scan to send us your enquiry</p>
        </Card>
        <Card className="space-y-4 print:hidden">
          <div>
            <h2 className="mb-1 text-lg font-bold">Link to share</h2>
            <p className="font-mono text-sm break-all select-all">{link}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <PrintButton>Print the QR code</PrintButton>
            <a href={link} target="_blank" className="inline-flex min-h-11 items-center text-teal-800 underline">
              Try the form
            </a>
          </div>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center font-medium text-teal-800">Use it on your own website</summary>
            <p className="mb-2 text-sm text-stone-700">
              Give this to the person who looks after your website. What visitors send arrives in your enquiries. A program can also send the same fields as JSON.
            </p>
            <pre className="overflow-x-auto rounded-lg bg-stone-100 p-3 text-xs select-all"><code>{html}</code></pre>
          </details>
          <form action={setFormActive.bind(null, slug, form.id, !form.isActive)}>
            <Button variant="secondary">{form.isActive ? "Close form" : "Reopen form"}</Button>
            <p className="mt-2 text-sm text-stone-600">
              {form.isActive ? "The link and QR code stop working until you reopen it." : "The link and QR code do not work now."}
            </p>
          </form>
        </Card>
      </div>
    </>
  );
}
