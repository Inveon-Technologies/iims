/** A question with its options. Right and chosen ones are named in words as well as in colour. */
export function QuestionText({ body, options, correct, chosen, answer, tolerance }: {
  body: string; options: string[]; correct?: number[]; chosen?: number[] | null; answer?: number | null; tolerance?: number;
}) {
  return (
    <div>
      <p className="font-medium break-words whitespace-pre-wrap">{body}</p>
      {options.length > 0 && (
        <ul className="mt-2 space-y-1">
          {options.map((option, index) => {
            const isRight = correct?.includes(index + 1);
            const isChosen = chosen?.includes(index + 1);
            return (
              <li key={index} className={`rounded px-2 py-1 break-words ${isRight ? "bg-teal-50" : isChosen ? "bg-red-50" : ""}`}>
                {option}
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
