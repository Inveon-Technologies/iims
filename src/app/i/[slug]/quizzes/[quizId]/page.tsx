import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormCheckbox, FormField, RowForm } from "@/components/action-form";
import { AnsweredQuestions } from "@/components/answered-questions";
import { QuestionText } from "@/components/question-text";
import { QuizState, StudentBadge } from "@/components/quiz-list";
import { Badge, ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import type { Transaction } from "@/db/as-user";
import { batchRoster, quizKeys, quizQuestions, quizzes } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { formatMarks, formatMoment } from "@/lib/assignments";
import { isFinished, isOver, isReleased, loadPaper, loadQuizzes, loadResults, type QuizRow } from "@/lib/quizzes";
import { hideQuiz, publishQuiz, releaseResults, removeFromQuiz, savePaperMarks, setMarks, startQuiz } from "../actions";

export const metadata: Metadata = { title: "Quiz" };

async function loadForTeacher(tx: Transaction, quizId: string, batchId: string) {
  return {
    questions: await tx
      .select({ question: quizQuestions, key: quizKeys })
      .from(quizQuestions)
      .innerJoin(quizKeys, eq(quizKeys.quizQuestionId, quizQuestions.id))
      .where(eq(quizQuestions.quizId, quizId))
      .orderBy(asc(quizQuestions.position)),
    ...(await loadResults(tx, quizId)),
    students: await tx
      .select({ membershipId: batchRoster.membershipId, name: batchRoster.name })
      .from(batchRoster)
      .where(and(eq(batchRoster.batchId, batchId), eq(batchRoster.role, "student")))
      .orderBy(asc(batchRoster.name)),
  };
}
type TeacherData = Awaited<ReturnType<typeof loadForTeacher>>;

export default async function QuizPage({ params }: PageProps<"/i/[slug]/quizzes/[quizId]">) {
  const { slug, quizId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds } = await requireInstitute(slug);
  requireId(quizId);
  const data = await asUser(user.id, async (tx) => {
    const [row] = await loadQuizzes(tx, user.id, and(eq(quizzes.id, quizId), eq(quizzes.instituteId, institute.id)), { withRemoved: true });
    if (!row) return null;
    const { branchId, batchId } = row.quiz;
    const leads = canTeachIn(branchId) || teacherBranchIds.includes(branchId);
    return {
      row,
      teacher: leads ? await loadForTeacher(tx, quizId, batchId) : null,
      paper: !leads && row.attempt && isReleased(row.quiz) ? await loadPaper(tx, quizId, row.attempt.id) : [],
    };
  });
  if (!data) notFound();
  const { row, teacher, paper } = data;
  const { quiz, batch, highest } = row;
  const at = (moment: Date) => formatMoment(moment, institute.timezone);

  return (
    <>
      <PageTitle title={quiz.name}>
        {teacher && <ButtonLink href={`/i/${slug}/quizzes/${quiz.id}/edit`} variant="secondary">Edit</ButtonLink>}
      </PageTitle>
      <Card className="mb-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={`/i/${slug}/batches/${quiz.batchId}`} className="text-teal-800 underline">{batch}</Link>
          {teacher ? <QuizState quiz={quiz} /> : <StudentBadge {...row} />}
        </div>
        <ul className="text-sm text-stone-600">
          {quiz.mode === "paper" ? (
            <li>Exam on paper, {at(quiz.opensAt)}. Highest marks: {quiz.paperMarks}.</li>
          ) : (
            <>
              <li>Opens {at(quiz.opensAt)} and closes {at(quiz.closesAt!)}.</li>
              <li>{quiz.minutes ? `${quiz.minutes === 1 ? "1 minute" : `${quiz.minutes} minutes`} from the moment you start.` : "No time limit before it closes."}</li>
              <li>{quiz.wrongMarks ? `A wrong answer costs ${quiz.wrongMarks} marks. An empty one costs nothing.` : "Wrong answers cost nothing."}</li>
              {quiz.draw && <li>{teacher ? `Each student gets ${quiz.draw} of the questions at random.` : `You get ${quiz.draw === 1 ? "1 question" : `${quiz.draw} questions`}.`}</li>}
              {highest !== null && <li>Highest marks: {highest}.</li>}
            </>
          )}
        </ul>
        {quiz.instructions && <p className="break-words whitespace-pre-wrap">{quiz.instructions}</p>}
        {teacher ? <TeacherActions slug={slug} row={row} hasQuestions={teacher.questions.length > 0} /> : <StudentStep slug={slug} row={row} at={at} />}
      </Card>
      {teacher && quiz.mode === "paper" && <PaperMarks slug={slug} row={row} {...teacher} />}
      {teacher && quiz.mode === "online" && (
        <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
          <Questions slug={slug} row={row} questions={teacher.questions} />
          {quiz.publishedAt && <Results slug={slug} row={row} {...teacher} />}
        </div>
      )}
      {paper.length > 0 && (
        <Card>
          <h2 className="mb-4 text-lg font-bold">Your answers</h2>
          <AnsweredQuestions slug={slug} rows={paper} />
        </Card>
      )}
    </>
  );
}

function TeacherActions({ slug, row: { quiz, taken, toMark }, hasQuestions }: { slug: string; row: QuizRow; hasQuestions: boolean }) {
  if (!quiz.isActive) return null;
  const canPublish = !quiz.publishedAt && (quiz.mode === "paper" || hasQuestions);
  const canRelease = !isReleased(quiz) && isOver(quiz) && (quiz.mode === "paper" || quiz.publishedAt);
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-3 border-t border-stone-200 pt-4">
      {canPublish && !(quiz.mode === "paper" && canRelease) && (
        <ActionForm action={publishQuiz.bind(null, slug, quiz.id)} submit="Show to students" />
      )}
      {canRelease && (
        <div>
          {toMark > 0 && <p className="mb-2 text-sm text-red-700">{toMark === 1 ? "1 written answer has" : `${toMark} written answers have`} no marks yet.</p>}
          <ActionForm action={releaseResults.bind(null, slug, quiz.id, quiz.mode)} submit="Release results" />
        </div>
      )}
      {quiz.publishedAt && !isReleased(quiz) && taken === 0 && (
        <RowForm action={hideQuiz.bind(null, slug, quiz.id)} submit="Hide from students again" label={`Hide ${quiz.name} from students`} />
      )}
      {quiz.mode === "online" && !quiz.publishedAt && <p className="text-sm text-stone-600">The questions are fixed once students can see the quiz.</p>}
    </div>
  );
}

function StudentStep({ slug, row: { quiz, attempt }, at }: { slug: string; row: QuizRow; at: (moment: Date) => string }) {
  if (quiz.mode === "paper") return null;
  if (attempt && !isFinished(attempt)) return <ButtonLink href={`/i/${slug}/quizzes/${quiz.id}/take`}>Go on writing</ButtonLink>;
  if (attempt) {
    return isReleased(quiz) ? null : (
      <Notice tone="success">Your answers are in. {quiz.autoRelease ? `Results come out after ${at(quiz.closesAt!)}.` : "Your teacher will release the results."}</Notice>
    );
  }
  if (isOver(quiz) || isReleased(quiz) || quiz.opensAt > new Date()) return null;
  return (
    <>
      <Notice tone="info">You can take this quiz once. {quiz.minutes && "The time keeps running if you close the page. "}Every answer is saved as you go.</Notice>
      <ActionForm action={startQuiz.bind(null, slug, quiz.id)} submit="Start now" />
    </>
  );
}

function Questions({ slug, row: { quiz }, questions }: { slug: string; row: QuizRow; questions: TeacherData["questions"] }) {
  const canEdit = !quiz.publishedAt;
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Questions ({questions.length})</h2>
        {canEdit && <ButtonLink href={`/i/${slug}/quizzes/${quiz.id}/questions`} variant={questions.length ? "secondary" : "primary"}>Choose questions</ButtonLink>}
      </div>
      {questions.length === 0 && <p>Choose questions from the bank to go on.</p>}
      <ol className="divide-y divide-stone-200">
        {questions.map(({ question, key }, index) => (
          <li key={question.id} className="py-4 first:pt-0 last:pb-0">
            <p className="mb-1 text-sm text-stone-600">Question {index + 1}, {question.marks} {question.marks === 1 ? "mark" : "marks"}</p>
            <QuestionText slug={slug} body={question.body} pictureId={question.pictureId} options={question.options} correct={key.correct} answer={key.answer} tolerance={key.tolerance} />
            {canEdit && (
              <div className="mt-2 flex flex-wrap items-start gap-x-6">
                <RowForm action={removeFromQuiz.bind(null, slug, question.id)} submit="Take out" label={`Take out question ${index + 1}`} />
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm text-teal-800">Change marks</summary>
                  <ActionForm action={setMarks.bind(null, slug, question.id)} submit="Save marks">
                    <FormField label={`Marks for question ${index + 1}`} name="marks" inputMode="decimal" required defaultValue={question.marks} />
                  </ActionForm>
                </details>
              </div>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Results({ slug, row: { quiz, highest }, online, students }: { slug: string; row: QuizRow } & TeacherData) {
  const started = new Set(online.map(({ attempt }) => attempt.membershipId));
  const missing = students.filter((student) => !started.has(student.membershipId));
  const finished = online.filter(({ attempt }) => isFinished(attempt));
  const average = finished.reduce((total, { marks }) => total + marks, 0) / finished.length;
  return (
    <Card>
      <h2 className="text-lg font-bold">Results</h2>
      <p className="text-sm text-stone-600">
        {finished.length} finished{finished.length > 0 && `, average ${Math.round(average * 100) / 100} of ${highest}`}
      </p>
      <ul className="mt-2 divide-y divide-stone-200">
        {online.map(({ attempt, marks, toMark }) => (
          <li key={attempt.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
            <Link href={`/i/${slug}/quizzes/${quiz.id}/students/${attempt.membershipId}`} className="text-teal-800 underline">{attempt.name}</Link>
            {!isFinished(attempt) ? <Badge muted>Writing now</Badge>
              : toMark > 0 ? <Badge tone="alert">{toMark} to mark</Badge>
              : <Badge>{formatMarks(marks, highest ?? 0)} marks</Badge>}
          </li>
        ))}
        {missing.map((student) => (
          <li key={student.membershipId} className="flex min-h-11 items-center justify-between gap-3 py-2">
            {student.name}
            <Badge muted>{isOver(quiz) ? "Not taken" : "Not started"}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PaperMarks({ slug, row: { quiz }, paper, students }: { slug: string; row: QuizRow } & TeacherData) {
  const saved = new Map(paper.map((result) => [result.membershipId, result]));
  const inBatch = new Set(students.map((student) => student.membershipId));
  const people = [...students, ...paper.filter((result) => !inBatch.has(result.membershipId))];
  return (
    <Card>
      <h2 className="text-lg font-bold">Marks</h2>
      <p className="mb-4 text-sm text-stone-600">Students left empty stay without marks, so you can go on later. {!isReleased(quiz) && "Nobody sees the marks until you release them."}</p>
      {people.length === 0 ? (
        <p>No students in this batch yet.</p>
      ) : (
        <ActionForm action={savePaperMarks.bind(null, slug, quiz.id)} submit="Save marks">
          <ul className="space-y-3">
            {people.map(({ membershipId, name }) => {
              const result = saved.get(membershipId);
              return (
                <li key={membershipId} className="grid grid-cols-[1fr_auto] items-end gap-4 sm:max-w-lg">
                  <FormField label={name} name={`marks:${membershipId}`} inputMode="decimal" defaultValue={result?.marks ?? ""} />
                  <FormCheckbox label="Absent" name={`absent:${membershipId}`} defaultChecked={result?.marks === null} />
                </li>
              );
            })}
          </ul>
        </ActionForm>
      )}
    </Card>
  );
}
