import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { PAGE_SIZE, Pages, readPage, Tabs } from "@/components/list-tools";
import { QuizList } from "@/components/quiz-list";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { asUser } from "@/db";
import { quizzes } from "@/db/schema";
import { requireInstitute } from "@/lib/access";
import { isToMark, isToTake, loadQuizzes } from "@/lib/quizzes";

export const metadata: Metadata = { title: "Quizzes and exams" };

export default async function QuizzesPage({ params, searchParams }: PageProps<"/i/[slug]/quizzes">) {
  const { slug } = await params;
  const { user, institute, isStaff, canManageBranch, teacherBranchIds } = await requireInstitute(slug);
  const query = await searchParams;
  const page = readPage(query.page);
  const onlyToDo = query.show === "todo";
  const rows = await asUser(user.id, (tx) =>
    loadQuizzes(
      tx, user.id,
      and(eq(quizzes.instituteId, institute.id), onlyToDo ? (isStaff ? isToMark : isToTake(user.id)) : undefined),
      { limit: PAGE_SIZE + 1, offset: (page - 1) * PAGE_SIZE },
    ),
  );
  const base = `/i/${slug}/quizzes`;
  return (
    <>
      <PageTitle title="Quizzes and exams">
        {isStaff && <ButtonLink href={`/i/${slug}/questions`} variant="secondary">Question bank</ButtonLink>}
      </PageTitle>
      <Tabs
        label="Which quizzes"
        items={[
          { href: base, label: "All", current: !onlyToDo },
          { href: `${base}?show=todo`, label: isStaff ? "To mark" : "Open now", current: onlyToDo },
        ]}
      />
      <Card>
        {rows.length === 0 && (
          <p>
            {onlyToDo
              ? isStaff ? "No written answers are waiting for marks." : "No quiz is open for you now."
              : isStaff ? "No quizzes yet. Open a batch to prepare one." : "You have no quizzes yet."}
          </p>
        )}
        <QuizList
          slug={slug} rows={rows.slice(0, PAGE_SIZE)} timezone={institute.timezone} showBatch
          leads={(branchId) => canManageBranch(branchId) || teacherBranchIds.includes(branchId)}
        />
      </Card>
      <Pages page={page} hasMore={rows.length > PAGE_SIZE} query={onlyToDo ? { show: "todo" } : {}} />
    </>
  );
}
