import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { asVisitor } from "@/db";
import type { DraftQuestion, QuestionKind } from "@/db/schema";
import { askAssistant, AssistantProblem, attempt, tagged } from "./claude";
import { env } from "./env";

type Waiting = {
  id: string; attempts: number; subject: string; topic: string | null; kinds: QuestionKind[]; wanted: number; wishes: string | null; is_current: boolean;
};

const answerForm = z.object({
  questions: z.array(
    z.object({
      kind: z.enum(["one", "many", "number", "written"]),
      question: z.string(),
      options: z.array(z.string()).describe("Four options for the kinds one and many, otherwise empty"),
      right: z.array(z.number()).describe("The places of the right options, counted from 1, otherwise empty"),
      answer: z.number().nullable().describe("The right number for the kind number, otherwise null"),
      tolerance: z.number().describe("The allowed difference for the kind number, otherwise 0"),
      explanation: z.string().describe("How to get to the answer, in one to four sentences"),
    }),
  ),
});

const system = `You help a teacher at a coaching institute in India to write questions for quizzes. The teacher reads every question, and keeps only the good ones.

- Write exactly as many questions as asked, only of the allowed kinds, mixed evenly. "one" has one right option, "many" has several, "number" is answered with a number, and "written" with a text that the teacher marks.
- Solve every question yourself before you give its answer. Exactly the options you name must be right, and nobody may be able to argue for another one.
- Make wrong options from mistakes that students really make. Put the right ones in different places.
- For a number, say in the question which unit and how many decimals you expect.
- Each question must be clear on its own, without a picture, and test something different.
- Go from easy to hard, unless the teacher wishes something else. Write in the language of the teacher's wishes, or in simple English.
- Write formulas in LaTeX between single dollar signs, such as $x^2$. Do not use Markdown or LaTeX outside of them.
- For a written question, the explanation tells the teacher what a full answer contains.`;

/** Only what the question bank accepts. The assistant sometimes marks an option that does not exist. */
export function toDraft({ kind, question, options, right, answer, tolerance, explanation }: z.infer<typeof answerForm>["questions"][number]): DraftQuestion | null {
  const body = question.trim();
  const base = { kind, body, options: [], correct: [], answer: null, tolerance: 0, explanation: explanation.trim().slice(0, 2000) || null };
  if (body.length < 2 || body.length > 2000) return null;
  if (kind === "written") return base;
  if (kind === "number") return answer === null || !Number.isFinite(answer) ? null : { ...base, answer, tolerance: Math.max(0, tolerance) };
  const texts = options.map((option) => option.trim());
  const correct = [...new Set(right)].sort((a, b) => a - b);
  const fits = texts.length >= 2 && texts.length <= 8 && texts.every((text) => text && text.length <= 500) && new Set(texts).size === texts.length
    && correct.length > 0 && (kind === "many" || correct.length === 1) && correct.every((place) => Number.isInteger(place) && place >= 1 && place <= texts.length);
  return fits ? { ...base, options: texts, correct } : null;
}

async function draftOne(request: Waiting) {
  const { result, problem, retryAt } = await attempt(request.attempts, async () => {
    if (!request.is_current) throw new AssistantProblem("The assistant was turned off.");
    const { questions } = await askAssistant({
      system,
      content: [{
        type: "text",
        text: `${tagged("subject", request.subject)}${tagged("topic", request.topic)}<kinds>${request.kinds.join(", ")}</kinds>\n<how_many>${request.wanted}</how_many>\n${
          tagged("wishes_or_material", request.wishes)}Write the questions.`,
      }],
      form: answerForm,
      words: { declined: "The assistant did not want to write these questions.", unreadable: "The assistant could not use what you wrote. Try it in other words." },
    });
    const drafts = questions.filter(({ kind }) => request.kinds.includes(kind)).map(toDraft).filter((draft) => draft !== null).slice(0, request.wanted);
    if (drafts.length === 0) throw new AssistantProblem("The assistant wrote no usable questions.", true);
    return drafts;
  });
  await asVisitor((tx) =>
    tx.execute(sql`select finish_question_request(${request.id}, ${result && JSON.stringify(result)}::jsonb, ${problem}, ${retryAt})`),
  );
}

/** Writes the questions that teachers have asked for. */
export async function draftQuestions() {
  if (!env().ANTHROPIC_API_KEY) return;
  for (;;) {
    const { rows } = await asVisitor((tx) => tx.execute<Waiting>(sql`select * from claim_question_requests(2)`));
    await Promise.all(rows.map(draftOne));
    if (rows.length < 2) return;
  }
}
