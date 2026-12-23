import type { Metadata } from "next";
import { and, desc, eq, isNull } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FieldError, FormCheckbox, FormField, FormTextArea, RowForm } from "@/components/action-form";
import { Formulas } from "@/components/formulas";
import { PlaceSelect } from "@/components/question-fields";
import { QuestionText } from "@/components/question-text";
import { RefreshWhileWaiting } from "@/components/refresh";
import { ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { questionRequests, type QuestionKind } from "@/db/schema";
import { requireStaff } from "@/lib/access";
import { hasAssistant } from "@/lib/assistant";
import { kindLabels, loadPlaces } from "@/lib/quizzes";
import { discardDrafts, keepDrafts, requestDrafts } from "../actions";

export const metadata: Metadata = { title: "Draft questions with AI" };

export default async function DraftQuestionsPage({ params }: PageProps<"/i/[slug]/questions/draft">) {
  const { slug } = await params;
  const { user, institute } = await requireStaff(slug);
  const { isOn, places, request } = await asUser(user.id, async (tx) => ({
    isOn: await hasAssistant(tx, institute.id),
    places: await loadPlaces(tx, institute.id),
    request: (
      await tx
        .select()
        .from(questionRequests)
        .where(and(eq(questionRequests.instituteId, institute.id), eq(questionRequests.requestedBy, user.id), isNull(questionRequests.closedAt)))
        .orderBy(desc(questionRequests.createdAt))
        .limit(1)
    )[0],
  }));
  if (!isOn && !request) notFound();
  const isRunning = request?.status === "waiting" || request?.status === "working";

  return (
    <>
      <PageTitle title="Draft questions with AI">
        <ButtonLink href={`/i/${slug}/questions`} variant="secondary">Question bank</ButtonLink>
      </PageTitle>
      {isRunning && (
        <Card>
          <p role="status">The assistant is writing {request.wanted === 1 ? "1 question" : `${request.wanted} questions`}. It usually takes a minute or two, and you can go on meanwhile.</p>
          <RefreshWhileWaiting />
        </Card>
      )}
      {request?.status === "done" && (
        <Card>
          <div className="mb-4"><Notice tone="info">Read each question and its answer. The assistant can be wrong. Only what you tick goes to the question bank, and you can edit it there.</Notice></div>
          <ActionForm action={keepDrafts.bind(null, slug, request.id)} submit="Add the ticked questions">
            <ul className="divide-y divide-stone-200">
              {request.drafts!.map((draft, index) => (
                <li key={index}>
                  <label className="flex gap-3 py-4">
                    <input type="checkbox" name="draft" value={index} className="mt-0.5 size-5 shrink-0 accent-teal-700" />
                    <div className="min-w-0 flex-1">
                      <QuestionText slug={slug} body={draft.body} options={draft.options} correct={draft.correct} answer={draft.answer} tolerance={draft.tolerance} />
                      {draft.explanation && <p className="mt-2 text-sm break-words whitespace-pre-wrap text-stone-600"><Formulas text={draft.explanation} /></p>}
                      <p className="mt-1 text-sm text-stone-600">{kindLabels[draft.kind]}</p>
                    </div>
                  </label>
                </li>
              ))}
            </ul>
          </ActionForm>
          <div className="mt-3"><RowForm action={discardDrafts.bind(null, slug, request.id)} submit="Throw all of them away" label="Throw all drafts away" /></div>
        </Card>
      )}
      {(!request || request.status === "failed") && (
        <Card>
          {request?.problem && <div className="mb-4"><Notice tone="error">{request.problem}</Notice></div>}
          {places.length === 0 ? (
            <Notice tone="info">Questions belong to a subject. The institute owner can add subjects on the Courses page.</Notice>
          ) : (
            <ActionForm action={requestDrafts.bind(null, slug)} submit="Write the questions">
              <div className="grid gap-4 sm:grid-cols-2">
                <PlaceSelect places={places} />
                <FormField label="How many questions" name="wanted" type="number" min={1} max={20} required defaultValue="10" />
              </div>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium">Kinds of questions</legend>
                <div className="flex flex-wrap gap-x-6">
                  {(Object.keys(kindLabels) as QuestionKind[]).map((kind) => (
                    <FormCheckbox key={kind} label={kindLabels[kind]} name={`kind_${kind}`} defaultChecked={kind === "one"} />
                  ))}
                </div>
                <FieldError name="kinds" />
              </fieldset>
              <FormTextArea
                label="Your wishes or material" name="wishes" rows={6} maxLength={5000}
                hint="For example the level, the language, or a page of your notes to ask about. It is sent to Anthropic, so leave out names of students."
              />
            </ActionForm>
          )}
        </Card>
      )}
    </>
  );
}
