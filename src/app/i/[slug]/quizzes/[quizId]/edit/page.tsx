import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, RowForm } from "@/components/action-form";
import { QuizFields } from "@/components/quiz-fields";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { quizzes } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { splitMoment } from "@/lib/assignments";
import { setQuizActive, updateQuiz } from "../../actions";

export const metadata: Metadata = { title: "Edit quiz" };

export default async function EditQuizPage({ params }: PageProps<"/i/[slug]/quizzes/[quizId]/edit">) {
  const { slug, quizId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  requireId(quizId);
  const [quiz] = await asUser(user.id, (tx) =>
    tx.select().from(quizzes).where(and(eq(quizzes.id, quizId), eq(quizzes.instituteId, institute.id))),
  );
  if (!quiz || !(canManageBranch(quiz.branchId) || teacherBranchIds.includes(quiz.branchId))) notFound();
  const open = splitMoment(quiz.opensAt, institute.timezone);
  const close = quiz.closesAt && splitMoment(quiz.closesAt, institute.timezone);
  return (
    <>
      <PageTitle title={`Edit ${quiz.name}`} />
      <Card>
        <ActionForm action={updateQuiz.bind(null, slug, quiz.id, quiz.mode)} submit="Save changes">
          <QuizFields
            mode={quiz.mode}
            values={{ ...quiz, openDay: open.day, openTime: open.time, closeDay: close?.day, closeTime: close?.time }}
          />
        </ActionForm>
      </Card>
      <Card className="mt-6">
        <p className="text-sm text-stone-600">{quiz.isActive ? "Removing hides it from students and lists. Marks are kept." : "This is removed. Students cannot see it."}</p>
        <RowForm
          action={setQuizActive.bind(null, slug, quiz.id, !quiz.isActive)}
          submit={quiz.isActive ? "Remove" : "Bring back"} label={`${quiz.isActive ? "Remove" : "Bring back"} ${quiz.name}`}
        />
      </Card>
    </>
  );
}
