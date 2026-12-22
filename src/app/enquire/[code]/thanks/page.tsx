import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicShell } from "@/components/public-shell";
import { Card } from "@/components/ui";
import { findPublicForm } from "@/lib/public-form";

export const metadata: Metadata = { title: "Thank you" };

export default async function ThanksPage({ params }: PageProps<"/enquire/[code]/thanks">) {
  const form = await findPublicForm((await params).code);
  if (!form) notFound();
  return (
    <PublicShell form={form} title="Thank you">
      <Card className="space-y-2">
        <p>We have your enquiry and will call you soon.</p>
        {form.phone && <p>You can also call us on {form.phone}.</p>}
        {form.address && <p className="text-stone-600">{form.address}</p>}
      </Card>
    </PublicShell>
  );
}
