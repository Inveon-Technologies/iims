import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { QuizFields } from "@/components/quiz-fields";
import { Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { batches } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { splitMoment } from "@/lib/assignments";
import { createQuiz } from "../../../../quizzes/actions";

export const metadata: Metadata = { title: "Prepare a quiz" };

const DAY_MS = 24 * 60 * 60_000;
const tomorrow = (timezone: string) => splitMoment(new Date(Date.now() + DAY_MS), timezone).day;

export default async function NewQuizPage({ params, searchParams }: PageProps<"/i/[slug]/batches/[batchId]/quizzes/new">) {
  const { slug, batchId } = await params;
  const { user, institute, canManageBranch, teacherBranchIds } = await requireStaff(slug);
  requireId(batchId);
  const mode = (await searchParams).mode === "paper" ? "paper" : "online";
  const [batch] = await asUser(user.id, (tx) =>
    tx.select().from(batches).where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id))),
  );
  if (!batch || !(canManageBranch(batch.branchId) || teacherBranchIds.includes(batch.branchId))) notFound();
  const day = tomorrow(institute.timezone);
  return (
    <>
      <PageTitle title={`${mode === "paper" ? "Exam on paper" : "Online quiz"} for ${batch.name}`} />
      <Card>
        <ActionForm action={createQuiz.bind(null, slug, batchId, mode)} submit={mode === "paper" ? "Save exam" : "Save and choose questions"}>
          <QuizFields mode={mode} values={{ openDay: day, openTime: "09:00", closeDay: day, closeTime: "21:00", minutes: 30 }} />
        </ActionForm>
        <p className="mt-4 text-sm text-stone-600">Students do not see it until you choose to show it.</p>
      </Card>
    </>
  );
}
