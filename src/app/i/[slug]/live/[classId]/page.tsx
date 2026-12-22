import type { Metadata } from "next";
import { and, asc, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormSelect, FormTextArea, RowForm } from "@/components/action-form";
import { LiveClassBadge } from "@/components/live-class-list";
import { Badge, ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import type { Transaction } from "@/db/as-user";
import {
  batches, batchRoster, classFeedback, classQuestionAskers, classQuestions, liveClasses, liveClassJoins, liveClassLinks,
} from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { formatMoment, splitMoment } from "@/lib/assignments";
import { canJoin, stateOf, type LiveClass } from "@/lib/live-classes";
import { today } from "@/lib/teaching";
import { answerQuestion, askQuestion, giveFeedback, joinClass, recordPresent, setQuestionShown } from "../actions";

export const metadata: Metadata = { title: "Class" };

const starLabels = ["Very hard to follow", "Hard to follow", "Okay", "Good", "Very good"];

async function loadForTeacher(tx: Transaction, { id, batchId }: LiveClass) {
  return {
    link: (await tx.select().from(liveClassLinks).where(eq(liveClassLinks.classId, id)))[0]?.link,
    students: await tx
      .select({ membershipId: batchRoster.membershipId, name: batchRoster.name })
      .from(batchRoster)
      .where(and(eq(batchRoster.batchId, batchId), eq(batchRoster.role, "student")))
      .orderBy(asc(batchRoster.name)),
    joins: await tx.select().from(liveClassJoins).where(eq(liveClassJoins.classId, id)),
  };
}

export default async function LiveClassPage({ params }: PageProps<"/i/[slug]/live/[classId]">) {
  const { slug, classId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireInstitute(slug);
  requireId(classId);
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ lesson: liveClasses, batch: batches.name })
      .from(liveClasses)
      .innerJoin(batches, eq(batches.id, liveClasses.batchId))
      .where(and(eq(liveClasses.id, classId), eq(liveClasses.instituteId, institute.id)));
    if (!found) return null;
    const { branchId } = found.lesson;
    return {
      ...found,
      teacher: canManageBranch(branchId) || teacherBranchIds.includes(branchId) ? await loadForTeacher(tx, found.lesson) : null,
      questions: await tx
        .select({ question: classQuestions, asker: classQuestionAskers.name })
        .from(classQuestions)
        .leftJoin(classQuestionAskers, eq(classQuestionAskers.questionId, classQuestions.id))
        .where(eq(classQuestions.classId, classId))
        .orderBy(asc(classQuestions.askedAt)),
      // A student gets only their own.
      feedback: await tx.select().from(classFeedback).where(eq(classFeedback.classId, classId)).orderBy(desc(classFeedback.givenAt)),
    };
  });
  if (!data) notFound();
  const { lesson, batch, teacher, questions, feedback } = data;
  const state = stateOf(lesson);
  const at = (moment: Date) => formatMoment(moment, institute.timezone);
  const average = feedback.reduce((sum, { stars }) => sum + stars, 0) / feedback.length;
  const isToday = splitMoment(lesson.startsAt, institute.timezone).day === today(institute.timezone).date;

  return (
    <>
      <PageTitle title={lesson.name}>
        {teacher && <ButtonLink href={`/i/${slug}/live/${lesson.id}/edit`} variant="secondary">{state === "over" ? "Edit or add recording" : "Edit"}</ButtonLink>}
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link href={`/i/${slug}/batches/${lesson.batchId}`} className="text-teal-800 underline">{batch}</Link>
              <LiveClassBadge lesson={lesson} />
            </div>
            <p className="text-sm text-stone-600">
              {lesson.isOnline ? "Online" : "In the room"}, {at(lesson.startsAt)} to {at(lesson.endsAt).split(", ").at(-1)}
            </p>
            {lesson.note && <p className="break-words whitespace-pre-wrap">{lesson.note}</p>}
            {teacher?.link && lesson.isOnline && state !== "over" && (
              <a href={teacher.link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-teal-800 underline">Open the online class</a>
            )}
            {!teacher && canJoin(lesson) && <ActionForm action={joinClass.bind(null, slug, lesson.id)} submit="Join class" />}
            {!teacher && lesson.isOnline && state === "planned" && !canJoin(lesson) && (
              <p className="text-sm">You can join here from 15 minutes before the start.</p>
            )}
            {lesson.recordingLink && (
              <a href={lesson.recordingLink} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-teal-800 underline">Watch the recording</a>
            )}
          </Card>
          <Card>
            <h2 className="text-lg font-bold">Questions</h2>
            {questions.length === 0 && <p className="mt-2 text-stone-600">No questions yet.</p>}
            <ul className="divide-y divide-stone-200">
              {questions.map(({ question, asker }) => (
                <li key={question.id} className="space-y-2 py-4">
                  <p className="text-sm text-stone-600">
                    {asker ? (teacher ? asker : "You") : "A classmate"}, {at(question.askedAt)} {!question.isActive && <Badge muted>Hidden from students</Badge>}
                  </p>
                  <p className="font-medium break-words whitespace-pre-wrap">{question.body}</p>
                  {question.answer && <p className="rounded bg-teal-50 px-3 py-2 break-words whitespace-pre-wrap">{question.answer}</p>}
                  {!question.answer && !teacher && <p className="text-sm text-stone-600">Not answered yet.</p>}
                  {teacher && (
                    <div className="flex flex-wrap items-start gap-x-6">
                      <details className="min-w-0 flex-1" open={!question.answer && question.isActive}>
                        <summary className="flex min-h-11 cursor-pointer items-center text-sm text-teal-800">{question.answer ? "Change answer" : "Answer"}</summary>
                        <ActionForm action={answerQuestion.bind(null, slug, question.id)} submit="Save answer">
                          <FormTextArea label="Your answer, for the whole batch" name="answer" required maxLength={5000} defaultValue={question.answer ?? ""} />
                        </ActionForm>
                      </details>
                      <RowForm
                        action={setQuestionShown.bind(null, slug, question.id, !question.isActive)}
                        submit={question.isActive ? "Hide" : "Show again"} label={`${question.isActive ? "Hide" : "Show"} the question ${question.body}`}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {!teacher && (
              <div className="border-t border-stone-200 pt-4">
                <ActionForm action={askQuestion.bind(null, slug, lesson.id)} submit="Send question">
                  <FormTextArea label="Ask a question" name="body" required maxLength={2000} hint="Your batch can read it, but only the teachers see your name." />
                </ActionForm>
              </div>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          {teacher && lesson.isOnline && <Joined slug={slug} lesson={lesson} isToday={isToday} timezone={institute.timezone} {...teacher} />}
          {teacher && (
            <Card>
              <h2 className="text-lg font-bold">Feedback</h2>
              {feedback.length === 0 ? (
                <p className="mt-2 text-stone-600">No feedback yet.</p>
              ) : (
                <p className="text-sm text-stone-600">{Math.round(average * 10) / 10} of 5 from {feedback.length === 1 ? "1 student" : `${feedback.length} students`}</p>
              )}
              <ul className="divide-y divide-stone-200">
                {feedback.map(({ id, name, stars, comment }) => (
                  <li key={id} className="py-3">
                    <p className="flex justify-between gap-3"><span>{name}</span><span className="tabular-nums">{stars} of 5</span></p>
                    {comment && <p className="text-sm break-words whitespace-pre-wrap text-stone-700">{comment}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {!teacher && state !== "planned" && (
            <Card>
              <h2 className="mb-3 text-lg font-bold">How was this class?</h2>
              <ActionForm action={giveFeedback.bind(null, slug, lesson.id)} submit={feedback.length ? "Change feedback" : "Send feedback"}>
                <FormSelect label="Your rating" name="stars" required defaultValue={feedback[0]?.stars ?? ""}>
                  <option value="" disabled>Choose</option>
                  {starLabels.map((label, index) => (
                    <option key={label} value={index + 1}>{index + 1}, {label.toLowerCase()}</option>
                  ))}
                </FormSelect>
                <FormTextArea label="Comment" name="comment" maxLength={2000} defaultValue={feedback[0]?.comment ?? ""} hint="Your teachers and the institute see this with your name." />
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Joined({ slug, lesson, isToday, timezone, students, joins }: {
  slug: string; lesson: LiveClass; isToday: boolean; timezone: string;
} & Awaited<ReturnType<typeof loadForTeacher>>) {
  const joinedAt = new Map(joins.map((join) => [join.membershipId, join.joinedAt]));
  const canRecord = isToday && stateOf(lesson) !== "planned" && students.length > 0;
  const list = (
    <ul className="divide-y divide-stone-200">
      {students.map(({ membershipId, name }) => {
        const joined = joinedAt.get(membershipId);
        return (
          <li key={membershipId}>
            <label className="flex min-h-11 items-center gap-3 py-2">
              {canRecord && <input type="checkbox" name="present" value={membershipId} defaultChecked={Boolean(joined)} className="size-5 shrink-0 accent-teal-700" />}
              <span className="flex-1">{name}</span>
              <span className="text-sm text-stone-600">{joined ? `joined ${splitMoment(joined, timezone).time}` : "not joined"}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
  return (
    <Card>
      <h2 className="text-lg font-bold">Who joined ({joins.length} of {students.length})</h2>
      <p className="text-sm text-stone-600">Joining shows that a student opened the link, not that they stayed. {canRecord && "Check the ticks before you save."}</p>
      {canRecord ? <ActionForm action={recordPresent.bind(null, slug, lesson.id)} submit="Mark ticked students present">{list}</ActionForm> : list}
    </Card>
  );
}
