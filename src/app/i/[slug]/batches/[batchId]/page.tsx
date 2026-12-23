import type { Metadata } from "next";
import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect, FormTextArea } from "@/components/action-form";
import { Badge, ButtonLink, Card, PageTitle, Progress, RowButton } from "@/components/ui";
import { LiveClassList } from "@/components/live-class-list";
import { NoteFiles } from "@/components/note-files";
import { QuizList } from "@/components/quiz-list";
import { WorkBadge } from "@/components/work-badge";
import { asUser } from "@/db";
import { assignments, batches, batchNotes, batchRoster, branches, courses, liveClasses, memberDirectory, memberships, quizzes, submissions, topicProgress } from "@/db/schema";
import { requireId, requireInstitute } from "@/lib/access";
import { formatMoment } from "@/lib/assignments";
import { loadLiveClasses } from "@/lib/live-classes";
import { loadQuizzes } from "@/lib/quizzes";
import { formatDay, formatDays, formatTimes, loadSyllabus } from "@/lib/teaching";
import { addBatchMembers, addNote, copyNotes, removeBatchMember, removeNote, setTopicDone } from "../actions";

export const metadata: Metadata = { title: "Batch" };

export default async function BatchPage({ params }: PageProps<"/i/[slug]/batches/[batchId]">) {
  const { slug, batchId } = await params;
  const { user, institute, canTeachIn, teacherBranchIds, isOwner, adminBranchIds } = await requireInstitute(slug);
  requireId(batchId);

  const data = await asUser(user.id, async (tx) => {
    const [found] = await tx
      .select({ batch: batches, course: courses.name, branch: branches.name })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .innerJoin(branches, eq(branches.id, batches.branchId))
      .where(and(eq(batches.id, batchId), eq(batches.instituteId, institute.id)));
    if (!found) return null;
    const { branchId } = found.batch;
    const manages = canTeachIn(branchId);
    const teaches = teacherBranchIds.includes(branchId);
    return {
      ...found,
      manages,
      // Someone who sees a batch as a teacher of its branch is one of its teachers.
      canEdit: manages || teaches,
      syllabus: await loadSyllabus(tx, found.batch.courseId),
      done: await tx
        .select({ topicId: topicProgress.topicId, completedOn: topicProgress.completedOn })
        .from(topicProgress)
        .where(and(eq(topicProgress.batchId, batchId), isNotNull(topicProgress.completedOn))),
      notes: await tx
        .select()
        .from(batchNotes)
        .where(and(eq(batchNotes.batchId, batchId), eq(batchNotes.isActive, true)))
        .orderBy(desc(batchNotes.createdAt)),
      others: manages || teaches
        ? await tx
            .selectDistinct({ id: batches.id, name: batches.name })
            .from(batches)
            .innerJoin(batchNotes, and(eq(batchNotes.batchId, batches.id), eq(batchNotes.isActive, true)))
            .where(and(ne(batches.id, batchId), eq(batches.instituteId, institute.id), sql`${batches.id} in (select app_private.led_batches())`))
            .orderBy(asc(batches.name))
        : [],
      work: await tx
        .select({ assignment: assignments, own: submissions })
        .from(assignments)
        .leftJoin(
          submissions,
          and(
            eq(submissions.assignmentId, assignments.id),
            inArray(submissions.membershipId, tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, user.id))),
          ),
        )
        .where(and(eq(assignments.batchId, batchId), eq(assignments.isActive, true)))
        .orderBy(desc(assignments.dueAt)),
      lessons: await loadLiveClasses(tx, eq(liveClasses.batchId, batchId), true, 5),
      quizzes: await loadQuizzes(tx, user.id, eq(quizzes.batchId, batchId)),
      roster: await tx.select().from(batchRoster).where(eq(batchRoster.batchId, batchId)).orderBy(asc(batchRoster.name)),
      // Managers choose from the whole branch, teachers from students they already teach.
      candidates: manages
        ? await tx
            .select({ membershipId: memberDirectory.id, name: memberDirectory.name, role: memberDirectory.role })
            .from(memberDirectory)
            .where(and(eq(memberDirectory.branchId, branchId), eq(memberDirectory.status, "active")))
            .orderBy(asc(memberDirectory.name))
        : teaches
          ? await tx
              .selectDistinct({ membershipId: batchRoster.membershipId, name: batchRoster.name, role: batchRoster.role })
              .from(batchRoster)
              .where(and(eq(batchRoster.branchId, branchId), eq(batchRoster.role, "student")))
              .orderBy(asc(batchRoster.name))
          : [],
    };
  });
  if (!data) notFound();

  const { batch, course, branch, manages, canEdit, syllabus, notes, others, roster } = data;
  const completed = new Map(data.done.map((row) => [row.topicId, row.completedOn!]));
  const allTopics = syllabus.flatMap((subject) => subject.chapters.flatMap((chapter) => chapter.topics));
  const topicName = new Map(allTopics.map((topic) => [topic.id, topic.name]));
  const countDone = (list: { id: string }[]) => list.filter((topic) => completed.has(topic.id)).length;
  const inBatch = new Set(roster.map((person) => person.membershipId));

  const groups = (["teacher", "student"] as const).map((role) => ({
    role,
    title: role === "teacher" ? "Teachers" : "Students",
    people: roster.filter((person) => person.role === role),
    candidates: data.candidates.filter((person) => person.role === role && !inBatch.has(person.membershipId)),
  }));

  return (
    <>
      <PageTitle title={batch.name}>
        {canEdit && (
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={`/i/${slug}/batches/${batch.id}/attendance`}>Attendance</ButtonLink>
            <ButtonLink href={`/i/${slug}/batches/${batch.id}/edit`} variant="secondary">
              Edit batch
            </ButtonLink>
            {(isOwner || adminBranchIds.includes(batch.branchId)) && (
              <ButtonLink href={`/i/${slug}/batches/${batch.id}/sell`} variant="secondary">Sell online</ButtonLink>
            )}
          </div>
        )}
      </PageTitle>
      <Card className="space-y-3">
        <p>
          <span className="font-medium">{course}</span>, {branch} {!batch.isActive && <Badge muted>Closed</Badge>}
        </p>
        <p>
          {formatDays(batch.weekdays)}, {formatTimes(batch)}
          {batch.room && `, ${batch.room}`}
        </p>
        <p className="text-sm text-stone-600">
          From {formatDay(batch.startsOn)}
          {batch.endsOn && ` to ${formatDay(batch.endsOn)}`}
        </p>
        {batch.onlineLink && (
          <p>
            <a href={batch.onlineLink} target="_blank" rel="noopener noreferrer" className="text-teal-800 underline">
              Open the online class
            </a>
          </p>
        )}
        <Progress done={countDone(allTopics)} total={allTopics.length} />
      </Card>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          {syllabus.map((subject) => {
            const list = subject.chapters.flatMap((chapter) => chapter.topics);
            return (
              <Card key={subject.id}>
                <h2 className="mb-2 text-lg font-bold">{subject.name}</h2>
                <Progress done={countDone(list)} total={list.length} />
                {subject.chapters.map((chapter) => (
                  <div key={chapter.id} className="mt-4">
                    <h3 className="text-sm font-medium text-stone-600">{chapter.name}</h3>
                    <ul>
                      {chapter.topics.map((topic) => {
                        const completedOn = completed.get(topic.id);
                        const line = (
                          <>
                            <span
                              aria-hidden
                              className={`grid size-5 shrink-0 place-items-center rounded border text-xs ${
                                completedOn ? "border-teal-700 bg-teal-700 text-white" : "border-stone-400 bg-white"
                              }`}
                            >
                              {completedOn && "✓"}
                            </span>
                            <span className="grow">{topic.name}</span>
                            {completedOn && <span className="text-sm text-stone-600">{formatDay(completedOn)}</span>}
                          </>
                        );
                        const row = "flex min-h-11 w-full items-center gap-3 text-left";
                        return (
                          <li key={topic.id}>
                            {canEdit ? (
                              <form action={setTopicDone.bind(null, slug, batch.id, topic.id, !completedOn)}>
                                <button role="checkbox" aria-checked={!!completedOn} aria-label={topic.name} className={`${row} hover:bg-stone-50`}>
                                  {line}
                                </button>
                              </form>
                            ) : (
                              <div className={row}>
                                {line}
                                <span className="sr-only">{completedOn ? "Completed" : "Not completed yet"}</span>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </Card>
            );
          })}
          {syllabus.length === 0 && (
            <Card>
              <p>This course has no syllabus yet.</p>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Coming classes</h2>
              {canEdit && <ButtonLink href={`/i/${slug}/batches/${batch.id}/live/new`} variant="secondary">Plan a class</ButtonLink>}
            </div>
            {data.lessons.length === 0 && <p className="mt-2 text-stone-600">No online or special classes planned.</p>}
            <LiveClassList slug={slug} rows={data.lessons} timezone={institute.timezone} />
          </Card>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Assignments</h2>
              {canEdit && (
                <ButtonLink href={`/i/${slug}/batches/${batch.id}/assignments/new`} variant="secondary">Give an assignment</ButtonLink>
              )}
            </div>
            {data.work.length === 0 && <p className="mt-2 text-stone-600">No assignments yet.</p>}
            <ul className="divide-y divide-stone-200">
              {data.work.map(({ assignment, own }) => (
                <li key={assignment.id} className="flex items-center justify-between gap-4 py-2">
                  <div className="min-w-0">
                    <Link href={`/i/${slug}/assignments/${assignment.id}`} className="break-words text-teal-800 underline">{assignment.name}</Link>
                    <p className="text-sm text-stone-600">By {formatMoment(assignment.dueAt, institute.timezone)}</p>
                  </div>
                  {!canEdit && <WorkBadge work={own} assignment={assignment} />}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="text-lg font-bold">Quizzes and exams</h2>
            {canEdit && (
              <div className="mt-3 flex flex-wrap gap-3">
                <ButtonLink href={`/i/${slug}/batches/${batch.id}/quizzes/new`} variant="secondary">Prepare a quiz</ButtonLink>
                <ButtonLink href={`/i/${slug}/batches/${batch.id}/quizzes/new?mode=paper`} variant="secondary">Add an exam on paper</ButtonLink>
                <ButtonLink href={`/i/${slug}/batches/${batch.id}/marks`} variant="secondary">Mark sheet</ButtonLink>
              </div>
            )}
            {data.quizzes.length === 0 && <p className="mt-2 text-stone-600">No quizzes yet.</p>}
            <QuizList slug={slug} rows={data.quizzes} timezone={institute.timezone} leads={() => canEdit} />
          </Card>
          {groups.map(({ role, title, people, candidates }) => (
            // A student sees only their own name here, so the list would mean nothing to them.
            (role === "teacher" || canEdit) && (
              <Card key={role}>
                <h2 className="mb-2 text-lg font-bold">
                  {title} {role === "student" && `(${people.length})`}
                </h2>
                {people.length === 0 && <p className="text-stone-600">Nobody yet.</p>}
                <ul className="divide-y divide-stone-200">
                  {people.map((person) => (
                    <li key={person.id} className="flex min-h-11 items-center justify-between gap-4">
                      {role === "student" ? (
                        <Link href={`/i/${slug}/batches/${batch.id}/students/${person.membershipId}`} className="text-teal-800 underline">{person.name}</Link>
                      ) : person.name}
                      {manages && (
                        <form action={removeBatchMember.bind(null, slug, person.id)}>
                          <RowButton aria-label={`Remove ${person.name} from this batch`}>Remove</RowButton>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
                {role === "student" && manages && people.length > 0 && (
                  <ButtonLink href={`/i/${slug}/batches/${batch.id}/certificates`} variant="secondary" className="mt-3">Certificates</ButtonLink>
                )}
                {candidates.length > 0 && (
                  <details className="mt-2">
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800">
                      Add {title.toLowerCase()}
                    </summary>
                    <ActionForm action={addBatchMembers.bind(null, slug, batch.id)} submit={`Add ${title.toLowerCase()}`}>
                      <div className="max-h-72 overflow-y-auto">
                        {candidates.map((person) => (
                          <label key={person.membershipId} className="flex min-h-11 items-center gap-3">
                            <input
                              type="checkbox"
                              name="membershipId"
                              value={person.membershipId}
                              className="size-5 accent-teal-700"
                            />
                            {person.name}
                          </label>
                        ))}
                      </div>
                    </ActionForm>
                  </details>
                )}
              </Card>
            )
          ))}

          <Card>
            <h2 className="mb-2 text-lg font-bold">Notes</h2>
            {notes.length === 0 && <p className="text-stone-600">No notes yet.</p>}
            <ul className="divide-y divide-stone-200">
              {notes.map((note) => (
                <li key={note.id} className="flex min-h-11 items-center justify-between gap-4 py-2">
                  <div>
                    {note.body
                      ? <Link href={`/i/${slug}/notes/${note.id}`} className="text-teal-800 underline">{note.title}</Link>
                      : (
                        <a href={note.url ?? `/i/${slug}/notes/${note.id}/file`} target="_blank" rel="noopener noreferrer" className="text-teal-800 underline">
                          {note.title}
                        </a>
                      )}
                    {note.topicId && topicName.has(note.topicId) && (
                      <p className="text-sm text-stone-600">{topicName.get(note.topicId)}</p>
                    )}
                  </div>
                  {canEdit && (
                    <form action={removeNote.bind(null, slug, note.id)}>
                      <RowButton aria-label={`Remove the note ${note.title}`}>Remove</RowButton>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            {canEdit && (
              <details className="mt-2">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800">
                  Share a note
                </summary>
                <ActionForm action={addNote.bind(null, slug, batch.id)} submit="Share note">
                  <FormField label="Title" name="title" required maxLength={200} />
                  <FormField
                    label="Link"
                    name="url"
                    type="url"
                    placeholder="https://"
                    hint="For example a file in Google Drive. Make sure your students can open it."
                  />
                  <FormTextArea label="Or write the note" name="body" maxLength={20000} rows={6} hint="Formulas go between dollar signs, such as $x^2$." />
                  <FormSelect label="Topic" name="topicId" defaultValue="">
                    <option value="">Whole batch</option>
                    {allTopics.map((topic) => (
                      <option key={topic.id} value={topic.id}>
                        {topic.name}
                      </option>
                    ))}
                  </FormSelect>
                </ActionForm>
              </details>
            )}
            {canEdit && (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800">Share files</summary>
                <NoteFiles action={`/i/${slug}/batches/${batch.id}/notes`} topics={allTopics} />
              </details>
            )}
            {canEdit && others.length > 0 && (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-teal-800">Copy notes from another batch</summary>
                <ActionForm action={copyNotes.bind(null, slug, batch.id)} submit="Copy notes" variant="secondary">
                  <FormSelect label="Batch" name="from" hint="Notes with a title that is here already are left out.">
                    {others.map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
                  </FormSelect>
                </ActionForm>
              </details>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
