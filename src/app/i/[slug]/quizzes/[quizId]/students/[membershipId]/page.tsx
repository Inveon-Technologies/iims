import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormField } from "@/components/action-form";
import { AnsweredQuestions } from "@/components/answered-questions";
import { ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { attempts, quizzes } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { formatMarks, formatMoment } from "@/lib/assignments";
import { isFinished, loadPaper } from "@/lib/quizzes";
import { markAnswer } from "../../../actions";

export const metadata: Metadata = { title: "Answers of a student" };

export default async function StudentAnswersPage({ params }: PageProps<"/i/[slug]/quizzes/[quizId]/students/[membershipId]">) {
  const { slug, quizId, membershipId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds } = await requireStaff(slug);
  requireId(quizId);
  requireId(membershipId);
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ quiz: quizzes, attempt: attempts })
      .from(attempts)
      .innerJoin(quizzes, eq(quizzes.id, attempts.quizId))
      .where(and(eq(quizzes.id, quizId), eq(quizzes.instituteId, institute.id), eq(attempts.membershipId, membershipId)));
    return found && { ...found, rows: await loadPaper(tx, quizId, found.attempt.id) };
  });
  if (!data || !(canTeachIn(data.quiz.branchId) || teacherBranchIds.includes(data.quiz.branchId))) notFound();
  const { quiz, attempt, rows } = data;
  const finished = isFinished(attempt);
  const sum = (values: (number | null)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);
  return (
    <>
      <PageTitle title={attempt.name}>
        <ButtonLink href={`/i/${slug}/quizzes/${quiz.id}`} variant="secondary">All students</ButtonLink>
      </PageTitle>
      <Card className="mb-6">
        <h2 className="text-lg font-bold">{quiz.name}</h2>
        <p className="text-2xl font-semibold tabular-nums">{formatMarks(sum(rows.map((row) => row.marks)), sum(rows.map((row) => row.question.marks)))} marks</p>
        <p className="text-sm text-stone-600">
          Started {formatMoment(attempt.startedAt, institute.timezone)}
          {finished && `, finished ${formatMoment(attempt.handedInAt ?? attempt.endsAt, institute.timezone)}`}.
        </p>
      </Card>
      {!finished && <div className="mb-6"><Notice tone="info">This student is still writing.</Notice></div>}
      <Card>
        <AnsweredQuestions
          slug={slug}
          rows={rows}
          marking={({ question, answer, marks }) =>
            finished && answer && question.kind === "written" && (
              <div className="max-w-xs">
                <ActionForm action={markAnswer.bind(null, slug, answer.id)} submit="Save marks">
                  <FormField label={`Marks out of ${question.marks}`} name="marks" inputMode="decimal" required defaultValue={marks ?? ""} />
                </ActionForm>
              </div>
            )
          }
        />
      </Card>
    </>
  );
}
