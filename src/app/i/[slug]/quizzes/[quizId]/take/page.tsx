import type { Metadata } from "next";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { Formulas } from "@/components/formulas";
import { QuestionPicture } from "@/components/question-picture";
import { QuizPaper } from "@/components/quiz-paper";
import { PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { quizzes } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { isFinished, loadPaper, loadQuizzes } from "@/lib/quizzes";

export const metadata: Metadata = { title: "Quiz" };

const secondsUntil = (moment: Date) => Math.max(0, Math.ceil((moment.getTime() - Date.now()) / 1000));

export default async function TakeQuizPage({ params }: PageProps<"/i/[slug]/quizzes/[quizId]/take">) {
  const { slug, quizId } = await params;
  const { user, institute } = await requireInstitute(slug);
  requireId(quizId);
  const data = await asUser(user.id, async (tx) => {
    const [row] = await loadQuizzes(tx, user.id, and(eq(quizzes.id, quizId), eq(quizzes.instituteId, institute.id)));
    return row && { ...row, rows: row.attempt ? await loadPaper(tx, quizId, row.attempt.id) : [] };
  });
  if (!data) notFound();
  const { quiz, attempt, rows } = data;
  if (!attempt || isFinished(attempt)) redirect(`/i/${slug}/quizzes/${quizId}`);
  // Each student gets an order of their own, which stays the same when the page is opened again.
  const place = (id: string) => createHash("sha256").update(attempt.id + id).digest("hex");
  const ordered = quiz.shuffle ? rows.toSorted((a, b) => (place(a.question.id) < place(b.question.id) ? -1 : 1)) : rows;
  return (
    <>
      <PageTitle title={quiz.name} />
      <QuizPaper
        slug={slug} quizId={quiz.id} secondsLeft={secondsUntil(attempt.endsAt)}
        questions={ordered.map(({ question, answer }) => ({
          id: question.id, kind: question.kind, marks: question.marks,
          body: <Formulas text={question.body} />, options: question.options.map((option, index) => <Formulas key={index} text={option} />),
          picture: <QuestionPicture slug={slug} id={question.pictureId} />,
          answer: { chosen: answer?.chosen ?? null, number: answer?.number ?? null, written: answer?.written ?? null },
        }))}
      />
    </>
  );
}
