import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { QuestionFields } from "@/components/question-fields";
import { Button, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { questions } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { kindLabels, loadPlaces } from "@/lib/quizzes";
import { removeQuestion, updateQuestion } from "../actions";

export const metadata: Metadata = { title: "Edit question" };

export default async function EditQuestionPage({ params }: PageProps<"/i/[slug]/questions/[questionId]">) {
  const { slug, questionId } = await params;
  const { user, institute, isOwner } = await requireStaff(slug);
  requireId(questionId);
  const { question, places } = await asUser(user.id, async (tx) => ({
    question: (await tx.select().from(questions).where(and(eq(questions.id, questionId), eq(questions.instituteId, institute.id))))[0],
    places: await loadPlaces(tx, institute.id),
  }));
  if (!question?.isActive || !(isOwner || question.createdBy === user.id)) notFound();
  return (
    <>
      <PageTitle title="Edit question" />
      <Card>
        <ActionForm action={updateQuestion.bind(null, slug, question.id)} submit="Save question">
          <QuestionFields slug={slug} values={question} places={places} labels={kindLabels} />
        </ActionForm>
        <p className="mt-4 text-sm text-stone-600">Quizzes that use this question already keep the earlier wording and answer.</p>
      </Card>
      <Card className="mt-6">
        <form action={removeQuestion.bind(null, slug, question.id)}>
          <Button variant="secondary">Remove from the bank</Button>
        </form>
      </Card>
    </>
  );
}
