import type { ReactNode } from "react";
import { formatMarks } from "@/lib/assignments";
import type { AnsweredQuestion } from "@/lib/quizzes";
import { Formulas } from "./formulas";
import { QuestionText } from "./question-text";

/** One student's answers beside the right ones. */
export function AnsweredQuestions({ slug, rows, marking }: { slug: string; rows: AnsweredQuestion[]; marking?: (row: AnsweredQuestion) => ReactNode }) {
  return (
    <ol className="divide-y divide-stone-200">
      {rows.map((row, index) => {
        const { question, key, answer, marks } = row;
        return (
          <li key={question.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-4 text-sm text-stone-600">
              <span>Question {index + 1}</span>
              <span className="tabular-nums">
                {!answer ? `Not answered, 0 of ${question.marks}` : marks === null ? "Waiting for marks" : `${formatMarks(marks, question.marks)} marks`}
              </span>
            </div>
            <QuestionText
              slug={slug} body={question.body} pictureId={question.pictureId} options={question.options} correct={key?.correct} chosen={answer?.chosen ?? []}
              answer={key?.answer} tolerance={key?.tolerance}
            />
            {answer?.number != null && <p>Answer given: {answer.number}</p>}
            {answer?.written && <p className="rounded bg-stone-100 px-3 py-2 break-words whitespace-pre-wrap">{answer.written}</p>}
            {key?.explanation && <p className="text-sm break-words whitespace-pre-wrap text-stone-600"><Formulas text={key.explanation} /></p>}
            {marking?.(row)}
          </li>
        );
      })}
    </ol>
  );
}
