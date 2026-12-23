import type { Metadata } from "next";
import { and, desc, eq, ilike, notInArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormField } from "@/components/action-form";
import { contains, PAGE_SIZE, Pages, readPage, readText, Search } from "@/components/list-tools";
import { PlaceSelect } from "@/components/question-fields";
import { QuestionText } from "@/components/question-text";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { questions, quizQuestions, quizzes, subjects, topics } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { kindLabels, loadPlaces } from "@/lib/quizzes";
import { addQuestions, addRandomQuestions } from "../../actions";

export const metadata: Metadata = { title: "Choose questions" };

export default async function ChooseQuestionsPage({ params, searchParams }: PageProps<"/i/[slug]/quizzes/[quizId]/questions">) {
  const { slug, quizId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds } = await requireStaff(slug);
  requireId(quizId);
  const query = await searchParams;
  const page = readPage(query.page);
  const text = readText(query.q);
  const { quiz, places, rows } = await asUser(user.id, async (tx) => ({
    places: await loadPlaces(tx, institute.id),
    quiz: (await tx.select().from(quizzes).where(and(eq(quizzes.id, quizId), eq(quizzes.instituteId, institute.id))))[0],
    rows: await tx
      .select({ question: questions, subject: subjects.name, topic: topics.name })
      .from(questions)
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .leftJoin(topics, eq(topics.id, questions.topicId))
      .where(
        and(
          eq(questions.instituteId, institute.id), eq(questions.isActive, true),
          text ? ilike(questions.body, contains(text)) : undefined,
          notInArray(questions.id, tx.select({ id: quizQuestions.questionId }).from(quizQuestions).where(eq(quizQuestions.quizId, quizId))),
        ),
      )
      .orderBy(desc(questions.createdAt), questions.id)
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
  }));
  if (!quiz || quiz.publishedAt || quiz.mode !== "online" || !(canTeachIn(quiz.branchId) || teacherBranchIds.includes(quiz.branchId))) notFound();
  return (
    <>
      <PageTitle title={`Questions for ${quiz.name}`}>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/i/${slug}/questions/new`} variant="secondary">Write new questions</ButtonLink>
          <ButtonLink href={`/i/${slug}/quizzes/${quiz.id}`} variant="secondary">Back to the quiz</ButtonLink>
        </div>
      </PageTitle>
      <Card className="mb-6">
        <details>
          <summary className="cursor-pointer font-semibold">Add questions at random</summary>
          <div className="mt-4">
            <ActionForm action={addRandomQuestions.bind(null, slug, quiz.id)} submit="Add at random" variant="secondary">
              <PlaceSelect places={places} />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="How many questions" name="count" type="number" min={1} max={200} required defaultValue="10" />
                <FormField label="Marks for each question" name="marks" inputMode="decimal" required defaultValue="1" />
              </div>
            </ActionForm>
          </div>
        </details>
      </Card>
      <Search label="Search in questions" value={text} />
      <Card>
        {rows.length === 0 ? (
          <p>{text ? "No other question has these words." : "No more questions in the bank. Write new ones first."}</p>
        ) : (
          <ActionForm action={addQuestions.bind(null, slug, quiz.id)} submit="Add the ticked questions">
            <div className="max-w-xs">
              <FormField label="Marks for each" name="marks" inputMode="decimal" required defaultValue="1" hint="You can change single questions later." />
            </div>
            <ul className="divide-y divide-stone-200">
              {rows.slice(0, PAGE_SIZE).map(({ question, subject, topic }) => (
                <li key={question.id}>
                  <label className="flex gap-3 py-4">
                    <input type="checkbox" name="question" value={question.id} className="mt-0.5 size-5 shrink-0 accent-teal-700" />
                    <div className="min-w-0 flex-1">
                      <QuestionText slug={slug} body={question.body} pictureId={question.pictureId} options={question.options} correct={question.correct} answer={question.answer} tolerance={question.tolerance} />
                      <p className="mt-1 text-sm text-stone-600">{subject}{topic && `, ${topic}`}. {kindLabels[question.kind]}</p>
                    </div>
                  </label>
                </li>
              ))}
            </ul>
          </ActionForm>
        )}
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={text ? { q: text } : {}} />
    </>
  );
}
