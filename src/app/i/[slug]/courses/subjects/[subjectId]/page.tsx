import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormTextArea } from "@/components/action-form";
import { Card, PageTitle, RowButton } from "@/components/ui";
import { asUser } from "@/db";
import { chapters, subjects, topics } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { addChapters, addTopics, removeItem, renameSubject, updateItem } from "../../actions";

export const metadata: Metadata = { title: "Syllabus" };

function EditItem({ slug, kind, id, name, place }: {
  slug: string;
  kind: "chapter" | "topic";
  id: string;
  name: string;
  place: number;
}) {
  return (
    <details className="grow">
      <summary className="flex min-h-11 cursor-pointer items-center justify-end text-sm text-teal-800 underline">
        <span className="sr-only">{name}: </span>Edit
      </summary>
      <div className="my-2 rounded-md bg-stone-50 p-4">
        <ActionForm action={updateItem.bind(null, slug, { kind, id })} submit="Save" key={place}>
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <FormField label="Name" name="name" required maxLength={200} defaultValue={name} />
            <FormField label="Place in list" name="place" type="number" min={1} required defaultValue={place} />
          </div>
        </ActionForm>
        <form action={removeItem.bind(null, slug, { kind, id })}>
          <RowButton>Remove this {kind}</RowButton>
        </form>
      </div>
    </details>
  );
}

export default async function SubjectPage({ params }: PageProps<"/i/[slug]/courses/subjects/[subjectId]">) {
  const { slug, subjectId } = await params;
  const { user, institute, isOwner } = await requireStaff(slug);
  requireId(subjectId);
  const { subject, chapterList, topicList } = await asUser(user.id, async (tx) => ({
    subject: (
      await tx
        .select()
        .from(subjects)
        .where(and(eq(subjects.id, subjectId), eq(subjects.instituteId, institute.id)))
    )[0],
    chapterList: await tx
      .select()
      .from(chapters)
      .where(and(eq(chapters.subjectId, subjectId), eq(chapters.isActive, true)))
      .orderBy(asc(chapters.position)),
    topicList: await tx
      .select()
      .from(topics)
      .where(and(eq(topics.subjectId, subjectId), eq(topics.isActive, true)))
      .orderBy(asc(topics.position)),
  }));
  if (!subject) notFound();

  return (
    <>
      <PageTitle title={`${subject.name} syllabus`} />
      {chapterList.length === 0 && (
        <Card>
          <p>{isOwner ? "Start by adding the chapters below." : "This subject has no chapters yet."}</p>
        </Card>
      )}
      <ol className="space-y-6">
        {chapterList.map((chapter, chapterIndex) => {
          const list = topicList.filter((topic) => topic.chapterId === chapter.id);
          return (
            <li key={chapter.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-x-4">
                  <h2 className="py-2.5 text-lg font-bold">
                    {chapterIndex + 1}. {chapter.name}
                  </h2>
                  {isOwner && (
                    <EditItem slug={slug} kind="chapter" id={chapter.id} name={chapter.name} place={chapterIndex + 1} />
                  )}
                </div>
                <ol className="divide-y divide-stone-200 border-t border-stone-200">
                  {list.map((topic, index) => (
                    <li key={topic.id} className="flex flex-wrap items-start justify-between gap-x-4">
                      <span className="py-2.5">{topic.name}</span>
                      {isOwner && <EditItem slug={slug} kind="topic" id={topic.id} name={topic.name} place={index + 1} />}
                    </li>
                  ))}
                </ol>
                {isOwner && (
                  <details className="mt-3" open={list.length === 0}>
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800">
                      Add topics to {chapter.name}
                    </summary>
                    <ActionForm action={addTopics.bind(null, slug, subject.id, chapter.id)} submit="Add topics">
                      <FormTextArea label="Topics, one per line" name="names" required />
                    </ActionForm>
                  </details>
                )}
              </Card>
            </li>
          );
        })}
      </ol>
      {isOwner && (
        <>
          <Card className="mt-6">
            <h2 className="mb-4 text-lg font-bold">Add chapters</h2>
            <ActionForm action={addChapters.bind(null, slug, subject.id)} submit="Add chapters">
              <FormTextArea label="Chapters, one per line" name="names" required />
            </ActionForm>
          </Card>
          <Card className="mt-6">
            <h2 className="mb-4 text-lg font-bold">Subject name</h2>
            <ActionForm action={renameSubject.bind(null, slug, subject.id)} submit="Save name">
              <FormField label="Subject name" name="name" required maxLength={120} defaultValue={subject.name} />
            </ActionForm>
          </Card>
        </>
      )}
    </>
  );
}
