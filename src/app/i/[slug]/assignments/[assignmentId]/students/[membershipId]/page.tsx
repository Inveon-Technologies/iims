import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormTextArea } from "@/components/action-form";
import { AiCheck } from "@/components/ai-check";
import { ScoreFields } from "@/components/criteria";
import { WorkPages } from "@/components/file-list";
import { ButtonLink, Card, PageTitle } from "@/components/ui";
import { WorkBadge } from "@/components/work-badge";
import { asUser } from "@/db";
import { assignmentGuides, assignments, batchRoster, submissions, workChecks } from "@/db/schema";
import { requireId, requireStaff } from "@/lib/access";
import { formatMoment, loadFiles } from "@/lib/assignments";
import { hasAssistant } from "@/lib/assistant";
import { currentCheck } from "@/lib/checks";
import { askAgain, checkWithAi, giveMarks } from "../../../actions";

export const metadata: Metadata = { title: "Mark work" };

export default async function MarkPage({ params, searchParams }: PageProps<"/i/[slug]/assignments/[assignmentId]/students/[membershipId]">) {
  const { slug, assignmentId, membershipId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds } = await requireStaff(slug);
  requireId(assignmentId);
  requireId(membershipId);
  const useSuggestion = (await searchParams).suggestion === "1";
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ assignment: assignments, guide: assignmentGuides.guide })
      .from(assignments)
      .leftJoin(assignmentGuides, eq(assignmentGuides.assignmentId, assignments.id))
      .where(and(eq(assignments.id, assignmentId), eq(assignments.instituteId, institute.id)));
    if (!found) return null;
    const [work] = await tx
      .select()
      .from(submissions)
      .where(and(eq(submissions.assignmentId, assignmentId), eq(submissions.membershipId, membershipId)));
    const [student] = await tx
      .select({ name: batchRoster.name })
      .from(batchRoster)
      .where(
        and(
          eq(batchRoster.batchId, found.assignment.batchId), eq(batchRoster.membershipId, membershipId), eq(batchRoster.role, "student"),
        ),
      );
    const checks = work
      ? await tx.select().from(workChecks).where(eq(workChecks.submissionId, work.id)).orderBy(asc(workChecks.createdAt))
      : [];
    const check = work && currentCheck(work, checks);
    return { ...found, work, check, assistant: await hasAssistant(tx, institute.id), name: student?.name ?? work?.name, files: work ? await loadFiles(tx, assignmentId, work.id) : [] };
  });
  if (!data?.name) notFound();
  const { assignment, guide, work, name, files, check, assistant } = data;
  if (!(canTeachIn(assignment.branchId) || teacherBranchIds.includes(assignment.branchId))) notFound();
  const seen = work?.handedInAt?.toISOString() ?? null;

  const suggestion = useSuggestion && check?.status === "done" ? check : null;

  return (
    <>
      <PageTitle title={name}>
        <ButtonLink href={`/i/${slug}/assignments/${assignment.id}`} variant="secondary">All students</ButtonLink>
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">{assignment.name}</h2>
            <WorkBadge work={work} assignment={assignment} />
          </div>
          {work?.handedInAt && <p className="text-sm text-stone-600">Handed in on {formatMoment(work.handedInAt, institute.timezone)}.</p>}
          {!work?.handedInAt && <p>Nothing was handed in here. You can still give marks, for example for work on paper.</p>}
          {work?.markedByAi && <p className="text-sm text-stone-600">The AI assistant marked this by itself. You can change it here.</p>}
          {work?.answer && <p className="break-words whitespace-pre-wrap">{work.answer}</p>}
          <WorkPages slug={slug} files={files} />
        </Card>
        <div className="space-y-6 lg:sticky lg:top-4">
          {work?.status === "handed_in" && (assistant || check) && (
            <AiCheck
              check={check} maxMarks={assignment.maxMarks} isUsed={suggestion !== null} canAsk={assistant}
              action={checkWithAi.bind(null, slug, assignment.id, membershipId)}
            />
          )}
          {/* The key gives each student a fresh form when the next one opens by itself. */}
          <Card key={`${membershipId}-${seen}-${suggestion?.id}`}>
            <ActionForm action={giveMarks.bind(null, slug, assignment.id, membershipId, seen)} submit={work?.status === "returned" ? "Save new marks" : "Return with marks"}>
              {assignment.criteria.length > 0 ? <ScoreFields criteria={assignment.criteria} scores={suggestion ? suggestion.scores : (work?.scores ?? null)} /> : <FormField
                label={`Marks out of ${assignment.maxMarks}`} name="marks" type="number" inputMode="decimal" step="any" min={0} max={assignment.maxMarks}
                required defaultValue={suggestion?.marks ?? work?.marks ?? ""}
              />}
              <FormTextArea label="Comments for the student" name="feedback" maxLength={2000} defaultValue={suggestion?.feedback ?? work?.feedback ?? ""} />
            </ActionForm>
            {work?.handedInAt && work.status !== "redo" && (
              <details className="mt-4 border-t border-stone-200 pt-2">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800">Ask for it again</summary>
                <ActionForm action={askAgain.bind(null, slug, assignment.id, membershipId, seen)} submit="Send back without marks">
                  <FormTextArea label="What to change" name="feedback" required maxLength={2000} />
                </ActionForm>
              </details>
            )}
          </Card>
          {guide && (
            <Card>
              <h2 className="text-sm font-semibold">Marking guide</h2>
              <p className="mt-1 text-sm break-words whitespace-pre-wrap">{guide}</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
