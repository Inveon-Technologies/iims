import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { QuestionFields } from "@/components/question-fields";
import { ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { requireStaff } from "@/lib/access";
import { kindLabels, loadPlaces } from "@/lib/quizzes";
import { addQuestion } from "../actions";

export const metadata: Metadata = { title: "Add questions" };

export default async function NewQuestionPage({ params }: PageProps<"/i/[slug]/questions/new">) {
  const { slug } = await params;
  const { user, institute } = await requireStaff(slug);
  const places = await asUser(user.id, (tx) => loadPlaces(tx, institute.id));
  return (
    <>
      <PageTitle title="Add questions">
        <ButtonLink href={`/i/${slug}/questions`} variant="secondary">Question bank</ButtonLink>
      </PageTitle>
      <Card>
        {places.length === 0 ? (
          <Notice tone="info">Questions belong to a subject. The institute owner can add subjects on the Courses page.</Notice>
        ) : (
          <ActionForm action={addQuestion.bind(null, slug)} submit="Add question">
            <QuestionFields slug={slug} values={{ kind: "one" }} places={places} labels={kindLabels} />
          </ActionForm>
        )}
      </Card>
    </>
  );
}
