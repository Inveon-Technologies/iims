import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Formulas } from "@/components/formulas";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches, batchNotes } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";

export const metadata: Metadata = { title: "Note" };

export default async function NotePage({ params }: PageProps<"/i/[slug]/notes/[noteId]">) {
  const { slug, noteId } = await params;
  const { user, institute } = await requireInstitute(slug);
  requireId(noteId);
  const [found] = await asUser(user.id, (tx) =>
    tx
      .select({ note: batchNotes, batch: batches.name })
      .from(batchNotes)
      .innerJoin(batches, eq(batches.id, batchNotes.batchId))
      .where(and(eq(batchNotes.id, noteId), eq(batchNotes.instituteId, institute.id), eq(batchNotes.isActive, true))),
  );
  if (!found?.note.body) notFound();
  const { note, batch } = found;
  return (
    <>
      <PageTitle title={note.title}>
        <ButtonLink href={`/i/${slug}/batches/${note.batchId}`} variant="secondary">Back to {batch}</ButtonLink>
      </PageTitle>
      <Card className="max-w-3xl">
        <p className="leading-relaxed break-words whitespace-pre-wrap"><Formulas text={note.body!} /></p>
      </Card>
    </>
  );
}
