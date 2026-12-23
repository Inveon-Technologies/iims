import { Formulas } from "./formulas";
import { QuestionPicture } from "./question-picture";

/** A question with its options. Right and chosen ones are named in words as well as in colour. */
export function QuestionText({ slug, body, pictureId, options, correct, chosen, answer, tolerance }: {
  slug: string; body: string; pictureId?: string | null; options: string[]; correct?: number[]; chosen?: number[] | null; answer?: number | null; tolerance?: number;
}) {
  return (
    <div>
      <p className="font-medium break-words whitespace-pre-wrap"><Formulas text={body} /></p>
      <QuestionPicture slug={slug} id={pictureId ?? null} />
      {options.length > 0 && (
        <ul className="mt-2 space-y-1">
          {options.map((option, index) => {
            const isRight = correct?.includes(index + 1);
            const isChosen = chosen?.includes(index + 1);
            return (
              <li key={index} className={`rounded px-2 py-1 break-words ${isRight ? "bg-teal-50" : isChosen ? "bg-red-50" : ""}`}>
                <Formulas text={option} />
                {(isRight || isChosen) && (
                  <span className={`ml-2 text-sm font-medium ${isRight ? "text-teal-800" : "text-red-800"}`}>
                    {[isChosen && (chosen === undefined ? "" : "chosen"), isRight ? "right" : isChosen && correct && "wrong"].filter(Boolean).join(", ")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {answer !== undefined && answer !== null && (
        <p className="mt-2 text-sm font-medium text-teal-800">Right answer: {answer}{tolerance ? `, up to ${tolerance} more or less` : ""}</p>
      )}
    </div>
  );
}
