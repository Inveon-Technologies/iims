import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm, FormTextArea, RowForm } from "@/components/action-form";
import { CheckAll } from "@/components/ai-check";
import { Criteria } from "@/components/criteria";
import { FileList } from "@/components/file-list";
import { FileUpload } from "@/components/file-upload";
import { Badge, ButtonLink, Card, Notice, PageTitle } from "@/components/ui";
import { WorkBadge } from "@/components/work-badge";
import { asUser } from "@/db";
import { assignmentGuides, assignments, batches, batchRoster, memberships, submissions, topics, workChecks } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { currentCheck, type Check } from "@/lib/checks";
import { formatMarks, formatMoment, loadFiles, type Work } from "@/lib/assignments";
import { hasAssistant } from "@/lib/assistant";
import { checkWithAi, handIn, takeBack } from "../actions";

export const metadata: Metadata = { title: "Assignment" };

export default async function AssignmentPage({ params }: PageProps<"/i/[slug]/assignments/[assignmentId]">) {
  const { slug, assignmentId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds } = await requireInstitute(slug);
  requireId(assignmentId);
  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ assignment: assignments, batch: batches.name, topic: topics.name, guide: assignmentGuides.guide })
      .from(assignments)
      .innerJoin(batches, eq(batches.id, assignments.batchId))
      .leftJoin(topics, eq(topics.id, assignments.topicId))
      .leftJoin(assignmentGuides, eq(assignmentGuides.assignmentId, assignments.id))
      .where(and(eq(assignments.id, assignmentId), eq(assignments.instituteId, institute.id)));
    if (!found) return null;
    const { branchId, batchId } = found.assignment;
    const leads = canTeachIn(branchId) || teacherBranchIds.includes(branchId);
    const questions = await loadFiles(tx, assignmentId);
    if (leads) {
      return {
        ...found, leads, questions,
        assistant: await hasAssistant(tx, institute.id),
        checks: await tx
          .select({ submissionId: workChecks.submissionId, handedInAt: workChecks.handedInAt, status: workChecks.status })
          .from(workChecks)
          .where(eq(workChecks.assignmentId, assignmentId))
          .orderBy(asc(workChecks.createdAt)),
        works: await tx.select().from(submissions).where(eq(submissions.assignmentId, assignmentId)).orderBy(asc(submissions.name)),
        students: await tx
          .select({ membershipId: batchRoster.membershipId, name: batchRoster.name })
          .from(batchRoster)
          .where(and(eq(batchRoster.batchId, batchId), eq(batchRoster.role, "student")))
          .orderBy(asc(batchRoster.name)),
      };
    }
    const [own] = await tx
      .select({ work: submissions })
      .from(submissions)
      .innerJoin(memberships, eq(memberships.id, submissions.membershipId))
      .where(and(eq(submissions.assignmentId, assignmentId), eq(memberships.userId, user.id)));
    return { ...found, leads, questions, own: own?.work, ownFiles: own ? await loadFiles(tx, assignmentId, own.work.id) : [] };
  });
  if (!data) notFound();
  const { assignment, batch, topic, guide, questions } = data;
  const base = `/i/${slug}/assignments/${assignment.id}`;

  return (
    <>
      <PageTitle title={assignment.name}>
        {data.leads && <ButtonLink href={`${base}/edit`} variant="secondary">Edit assignment</ButtonLink>}
      </PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <Card className="space-y-4">
          <div>
            <p>
              <Link href={`/i/${slug}/batches/${assignment.batchId}`} className="text-teal-800 underline">{batch}</Link>
              {topic && `, ${topic}`} {!assignment.isActive && <Badge muted>Removed</Badge>}
            </p>
            <p className="text-sm text-stone-600">
              Hand in by {formatMoment(assignment.dueAt, institute.timezone)}. Highest marks: {assignment.maxMarks}.{" "}
              {assignment.allowLate ? "Late work is accepted." : "Late work is not accepted."}
            </p>
          </div>
          {assignment.instructions && <p className="break-words whitespace-pre-wrap">{assignment.instructions}</p>}
          <Criteria criteria={assignment.criteria} />
          <FileList slug={slug} files={questions} canRemove={data.leads} />
          {data.leads && <FileUpload action={`${base}/files`} label="Add files for the students" />}
          {data.leads && assignment.autoReturn && (
            <Notice tone="info">
              {data.assistant ? "The AI assistant returns work by itself when it is sure. The rest waits for you." : "The AI assistant is off, so all work waits for you."}
            </Notice>
          )}
          {guide && (
            <div className="border-t border-stone-200 pt-4">
              <h2 className="text-sm font-semibold">Marking guide, not shown to students</h2>
              <p className="mt-1 text-sm break-words whitespace-pre-wrap">{guide}</p>
            </div>
          )}
        </Card>
        {data.leads ? (
          <StudentTable base={base} assignment={assignment} works={data.works} students={data.students} checks={data.checks}>
            {data.assistant && <CheckAll works={data.works} checks={data.checks} action={checkWithAi.bind(null, slug, assignment.id, null)} />}
          </StudentTable>
        ) : (
          <OwnWork slug={slug} base={base} assignment={assignment} work={data.own} files={data.ownFiles} timezone={institute.timezone} />
        )}
      </div>
    </>
  );
}

type Assignment = typeof assignments.$inferSelect;

function StudentTable({ base, assignment, works, checks, students, children }: {
  base: string; assignment: Assignment; works: Work[]; checks: Check[]; children?: ReactNode; students: { membershipId: string; name: string }[];
}) {
  const inBatch = new Set(students.map((student) => student.membershipId));
  const byStudent = new Map(works.map((work) => [work.membershipId, work]));
  // Work of someone who has left the batch stays in the list.
  const people = [...students, ...works.filter((work) => !inBatch.has(work.membershipId))];
  const waiting = people.filter((person) => byStudent.get(person.membershipId)?.status === "handed_in");
  const suggested = new Set(works.filter((work) => currentCheck(work, checks)?.status === "done").map((work) => work.membershipId));
  const rest = people.filter((person) => !waiting.includes(person));
  return (
    <Card>
      <h2 className="text-lg font-bold">Students</h2>
      <p className="text-sm text-stone-600">
        {waiting.length} to mark, {works.filter((work) => work.status === "returned").length} of {people.length} marked
      </p>
      {people.length === 0 && <p className="mt-2">No students in this batch yet.</p>}
      {children}
      <ul className="mt-2 divide-y divide-stone-200">
        {[...waiting, ...rest].map((person) => (
          <li key={person.membershipId} className="flex min-h-11 items-center justify-between gap-3 py-2">
            <Link href={`${base}/students/${person.membershipId}`} className="text-teal-800 underline">{person.name}</Link>
            <span className="flex flex-wrap justify-end gap-1">
              {byStudent.get(person.membershipId)?.markedByAi && <Badge>Marked by AI</Badge>}
              {suggested.has(person.membershipId) && <Badge>Checked by AI</Badge>}
              <WorkBadge work={byStudent.get(person.membershipId)} assignment={assignment} />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function OwnWork({ slug, base, assignment, work, files, timezone }: {
  slug: string; base: string; assignment: Assignment; work?: Work; files: Awaited<ReturnType<typeof loadFiles>>; timezone: string;
}) {
  const isOver = assignment.dueAt < new Date();
  const isOpen = work?.status === "redo" || ((!work || work.status === "draft") && (!isOver || assignment.allowLate));
  // Comments on work that has no marks mean that the teacher asked for it again.
  const canTakeBack = work?.status === "handed_in" && (!isOver || assignment.allowLate || work.feedback !== null);
  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Your work</h2>
        <WorkBadge work={work} assignment={assignment} />
      </div>
      {work?.status === "returned" && (
        <p className="text-2xl font-semibold tabular-nums">{formatMarks(work.marks!, assignment.maxMarks)} marks</p>
      )}
      {work?.status === "returned" && work.scores && <Criteria criteria={assignment.criteria} scores={work.scores} />}
      {work?.status === "returned" && work.markedByAi && (
        <p className="text-sm text-stone-600">Marked by an AI assistant, as your teacher chose for this assignment. It can be wrong. Ask your teacher if something does not look right.</p>
      )}
      {work?.feedback && (
        <Notice tone="info">
          <p className="font-medium">{work.status === "returned" ? work.markedByAi ? "Comments" : "Your teacher's comments" : "Your teacher asked for this again"}</p>
          <p className="break-words whitespace-pre-wrap">{work.feedback}</p>
        </Notice>
      )}
      <FileList slug={slug} files={files} canRemove={isOpen} />
      {isOpen ? (
        <>
          {isOver && work?.status !== "redo" && <Notice tone="info">The time is over. You can still hand in, and it will show as late.</Notice>}
          <FileUpload action={`${base}/files`} label="Add photos of your pages, or a PDF" />
          <ActionForm action={handIn.bind(null, slug, assignment.id)} submit="Hand in">
            <FormTextArea label="Answer or note for your teacher" name="answer" maxLength={5000} defaultValue={work?.answer ?? ""} />
          </ActionForm>
          {files.length > 0 && <p className="text-sm text-stone-600">Your teacher sees your files only after you press Hand in.</p>}
        </>
      ) : (
        <>
          {work?.answer && <p className="break-words whitespace-pre-wrap">{work.answer}</p>}
          {work?.handedInAt && <p className="text-sm text-stone-600">Handed in on {formatMoment(work.handedInAt, timezone)}.</p>}
          {!work?.handedInAt && work?.status !== "returned" && <p>The time to hand this in is over. Ask your teacher.</p>}
        </>
      )}
      {canTakeBack && <RowForm action={takeBack.bind(null, slug, assignment.id)} submit="Take it back to change it" label="Take your work back to change it" />}
    </Card>
  );
}
