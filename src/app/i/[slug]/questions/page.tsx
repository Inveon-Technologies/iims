import type { Metadata } from "next";
import { and, desc, eq, ilike } from "drizzle-orm";
import Link from "next/link";
import { contains, PAGE_SIZE, Pages, readPage, readText, Search } from "@/components/list-tools";
import { QuestionText } from "@/components/question-text";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { questions, subjects, topics } from "@/db/schema";
import { requireStaff } from "@/lib/access";
import { hasAssistant } from "@/lib/assistant";
import { kindLabels } from "@/lib/quizzes";

export const metadata: Metadata = { title: "Question bank" };

export default async function QuestionsPage({ params, searchParams }: PageProps<"/i/[slug]/questions">) {
  const { slug } = await params;
  const { user, institute, isOwner } = await requireStaff(slug);
  const query = await searchParams;
  const page = readPage(query.page);
  const text = readText(query.q);
  const { canDraft, rows } = await asUser(user.id, async (tx) => ({
    canDraft: await hasAssistant(tx, institute.id),
    rows: await tx
      .select({ question: questions, subject: subjects.name, topic: topics.name })
      .from(questions)
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .leftJoin(topics, eq(topics.id, questions.topicId))
      .where(and(eq(questions.instituteId, institute.id), eq(questions.isActive, true), text ? ilike(questions.body, contains(text)) : undefined))
      .orderBy(desc(questions.createdAt), questions.id)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  }));
  return (
    <>
      <PageTitle title="Question bank">
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/i/${slug}/questions/new`}>Add questions</ButtonLink>
          {canDraft && <ButtonLink href={`/i/${slug}/questions/draft`} variant="secondary">Draft with AI</ButtonLink>}
          <ButtonLink href={`/i/${slug}/quizzes`} variant="secondary">Quizzes</ButtonLink>
        </div>
      </PageTitle>
      <Search label="Search in questions" value={text} />
      <Card>
        {rows.length === 0 && <p>{text ? "No question has these words." : "No questions yet. Everyone who teaches here can add and use them."}</p>}
        <ul className="divide-y divide-stone-200">
          {rows.slice(0, PAGE_SIZE).map(({ question, subject, topic }) => (
            <li key={question.id} className="py-4 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-4">
                <p className="text-sm text-stone-600">{subject}{topic && `, ${topic}`}. {kindLabels[question.kind]}</p>
                {(isOwner || question.createdBy === user.id) && (
                  <Link href={`/i/${slug}/questions/${question.id}`} aria-label={`Edit the question ${question.body}`} className="text-sm text-teal-800 underline">Edit</Link>
                )}
              </div>
              <QuestionText slug={slug} body={question.body} pictureId={question.pictureId} options={question.options} correct={question.correct} answer={question.answer} tolerance={question.tolerance} />
            </li>
          ))}
        </ul>
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={text ? { q: text } : {}} />
    </>
  );
}
