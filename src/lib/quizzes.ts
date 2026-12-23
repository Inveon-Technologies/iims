import "server-only";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { databaseError, type Transaction } from "@/db/as-user";
import {
  answerMarks, attemptAnswers, attempts, batches, chapters, paperResults, quizKeys, quizQuestions, quizzes, subjects, topics, type QuestionKind,
} from "@/db/schema";
import type { FormState } from "./forms";
import { rejected } from "./rejected";

export type Quiz = typeof quizzes.$inferSelect;
export type Attempt = typeof attempts.$inferSelect;

export const kindLabels: Record<QuestionKind, string> = {
  one: "One right answer", many: "Several right answers", number: "A number", written: "Written, marked by you",
};

/** What the database says when a quiz cannot be changed or answered, in words for the person. */
const refusals: Record<string, string> = {
  no_questions: "Add at least one question first.",
  already_over: "The closing time has passed. Choose a later one first.",
  quiz_started: "A student has started already, so this cannot change any more. You can still let it close later.",
  quiz_published: "Students can see this quiz already, so its questions are fixed.",
  results_are_out: "The results are out already, so this cannot change any more.",
  marks_given: "Some students already have more marks than this.",
  not_over_yet: "Results can be released once it is over.",
  not_open_yet: "This quiz is not open yet.",
  time_over: "The time is over.",
  still_writing: "This student is still writing.",
  marks_too_high: "These marks are more than the highest marks.",
  too_few_questions: "Each student gets more questions than the quiz has. Add more questions, or lower the number.",
  marks_differ: "Give every question the same marks, because students get different ones.",
  ai_off: "The owner has not turned on the AI assistant.",
  ai_limit: "Your institute has used the assistant as often as it can this month.",
  still_drafting: "Your last questions are still being written.",
  too_many_questions: "A quiz can have at most 200 questions.",
};

export function refused(error: unknown, values: Record<string, string> = {}): FormState {
  const message = refusals[databaseError(error)?.message ?? ""];
  return message ? { error: message, values } : rejected(error, values);
}

export const isReleased = (quiz: Quiz, now = new Date()) =>
  quiz.releasedAt !== null || (quiz.autoRelease && quiz.closesAt !== null && quiz.closesAt < now);
export const isOver = (quiz: Quiz, now = new Date()) => (quiz.closesAt ?? quiz.opensAt) < now;
/** A turn ends when the student hands in, or by itself when the time is over. */
export const isFinished = (attempt: Attempt, now = new Date()) => attempt.handedInAt !== null || attempt.endsAt < now;

/** Needs a query that joins another table, or the column names lose their table. */
const highestMarks = sql<number | null>`coalesce(${quizzes.paperMarks}, (
  select case when ${quizzes.draw} is null then sum(x.marks) else min(x.marks) * ${quizzes.draw} end from quiz_questions x where x.quiz_id = ${quizzes.id}
))::float8`;

/** An online quiz that a person can still take now. */
export const isToTake = (userId: string) => sql<boolean>`(
  ${quizzes.mode} = 'online' and ${quizzes.publishedAt} is not null and ${quizzes.releasedAt} is null
  and now() >= ${quizzes.opensAt} and now() < ${quizzes.closesAt}
  and exists (
    select 1 from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = ${quizzes.batchId} and bm.is_active and m.user_id = ${userId} and m.role = 'student'
      and not exists (
        select 1 from attempts a where a.quiz_id = ${quizzes.id} and a.membership_id = m.id
          and (a.handed_in_at is not null or a.ends_at < now())
      )
  )
)`;

const writtenToMark = sql<number>`(
  select count(*)::int from attempt_answers x
  join quiz_questions q on q.id = x.quiz_question_id join attempts a on a.id = x.attempt_id
  where x.quiz_id = ${quizzes.id} and x.batch_id in (select app_private.led_batches())
    and q.kind = 'written' and (a.handed_in_at is not null or a.ends_at < now())
    and not exists (select 1 from answer_marks m where m.answer_id = x.id)
)`;
export const isToMark = sql<boolean>`${writtenToMark} > 0`;

/** Quizzes with the person's own turn, or with what waits for the teacher. */
export function loadQuizzes(
  tx: Transaction, userId: string, where: SQL | undefined,
  { limit = 1000, offset = 0, withRemoved = false } = {},
) {
  const own = sql`(select m.id from memberships m where m.user_id = ${userId})`;
  return tx
    .select({
      quiz: quizzes,
      batch: batches.name,
      highest: highestMarks,
      taken: sql<number>`(select count(*)::int from attempts a where a.quiz_id = ${quizzes.id})`,
      toMark: writtenToMark,
      attempt: attempts,
      paper: paperResults,
      marks: sql<number>`coalesce((select sum(x.marks) from answer_marks x where x.attempt_id = ${attempts.id}), 0)::float8`,
    })
    .from(quizzes)
    .innerJoin(batches, eq(batches.id, quizzes.batchId))
    .leftJoin(attempts, and(eq(attempts.quizId, quizzes.id), sql`${attempts.membershipId} in ${own}`))
    .leftJoin(paperResults, and(eq(paperResults.quizId, quizzes.id), sql`${paperResults.membershipId} in ${own}`))
    .where(and(withRemoved ? undefined : eq(quizzes.isActive, true), where))
    .orderBy(desc(quizzes.opensAt), quizzes.id)
    .limit(limit)
    .offset(offset);
}
export type QuizRow = Awaited<ReturnType<typeof loadQuizzes>>[number];

/** Every student's result in a quiz that the person may see. Written answers still to mark are counted. */
export async function loadResults(tx: Transaction, quizId: string) {
  const online = await tx
    .select({
      attempt: attempts,
      marks: sql<number>`coalesce((select sum(x.marks) from ${answerMarks} x where x.attempt_id = attempts.id), 0)::float8`,
      toMark: sql<number>`(
        select count(*)::int from ${attemptAnswers} x join ${quizQuestions} q on q.id = x.quiz_question_id
        where x.attempt_id = attempts.id and q.kind = 'written'
          and not exists (select 1 from ${answerMarks} m where m.answer_id = x.id)
      )`,
    })
    .from(attempts)
    .where(eq(attempts.quizId, quizId))
    .orderBy(asc(attempts.name));
  const paper = await tx.select().from(paperResults).where(eq(paperResults.quizId, quizId)).orderBy(asc(paperResults.name));
  return { online, paper };
}

/** Finished turns and typed-in marks of a whole batch, one row for each student and quiz. */
export async function loadBatchMarks(tx: Transaction, batchId: string) {
  const quiz = { id: quizzes.id, name: quizzes.name, opensAt: quizzes.opensAt, highest: sql<number>`${highestMarks}` };
  const active = and(eq(quizzes.batchId, batchId), eq(quizzes.isActive, true));
  const online = await tx
    .select({
      ...quiz, student: attempts.membershipId,
      marks: sql<number | null>`coalesce((select sum(x.marks) from answer_marks x where x.attempt_id = ${attempts.id}), 0)::float8`,
    })
    .from(quizzes)
    .innerJoin(attempts, eq(attempts.quizId, quizzes.id))
    .where(and(active, sql`(${attempts.handedInAt} is not null or ${attempts.endsAt} < now())`));
  const paper = await tx
    .select({ ...quiz, student: paperResults.membershipId, marks: paperResults.marks })
    .from(quizzes)
    .innerJoin(paperResults, eq(paperResults.quizId, quizzes.id))
    .where(active);
  return [...online, ...paper];
}

/** Questions in order, each with its key, one student's answer and its marks, as far as the person may see them. */
export async function loadPaper(tx: Transaction, quizId: string, attemptId: string) {
  return tx
    .select({ question: quizQuestions, key: quizKeys, answer: attemptAnswers, marks: answerMarks.marks })
    .from(quizQuestions)
    .leftJoin(quizKeys, eq(quizKeys.quizQuestionId, quizQuestions.id))
    .leftJoin(attemptAnswers, and(eq(attemptAnswers.quizQuestionId, quizQuestions.id), eq(attemptAnswers.attemptId, attemptId)))
    .leftJoin(answerMarks, eq(answerMarks.answerId, attemptAnswers.id))
    .where(
      and(
        eq(quizQuestions.quizId, quizId),
        // Leaves out what this student did not get.
        sql`exists (select 1 from attempts a where a.id = ${attemptId} and (a.drawn is null or ${quizQuestions.id} = any(a.drawn)))`,
      ),
    )
    .orderBy(asc(quizQuestions.position));
}
export type AnsweredQuestion = Awaited<ReturnType<typeof loadPaper>>[number];

/** All subjects with their topics, for choosing where a question belongs. */
export async function loadPlaces(tx: Transaction, instituteId: string) {
  const rows = await tx
    .select({ subjectId: subjects.id, subject: subjects.name, topicId: topics.id, topic: topics.name })
    .from(subjects)
    .leftJoin(chapters, and(eq(chapters.subjectId, subjects.id), eq(chapters.isActive, true)))
    .leftJoin(topics, and(eq(topics.chapterId, chapters.id), eq(topics.isActive, true)))
    .where(eq(subjects.instituteId, instituteId))
    .orderBy(asc(subjects.name), asc(subjects.id), asc(chapters.position), asc(topics.position));
  const result: { id: string; name: string; topics: { id: string; name: string }[] }[] = [];
  for (const row of rows) {
    if (result.at(-1)?.id !== row.subjectId) result.push({ id: row.subjectId, name: row.subject, topics: [] });
    if (row.topicId) result.at(-1)!.topics.push({ id: row.topicId, name: row.topic! });
  }
  return result;
}
export type Places = Awaited<ReturnType<typeof loadPlaces>>;
