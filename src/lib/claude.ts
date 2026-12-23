import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { env } from "./env";
import { logError } from "./log-error";

const MODEL = "claude-opus-5-6";
const MAX_ATTEMPTS = 4;

export type Block = Anthropic.Beta.BetaContentBlockParam;

/** A failure in words for the teacher. */
export class AssistantProblem extends Error {
  constructor(message: string, readonly temporary = false) {
    super(message);
  }
}

/** Asks once and returns an answer in the given form. */
export async function askAssistant<Form extends z.ZodType>({ system, content, form, words }: {
  system: string; content: Block[]; form: Form; words: { declined: string; unreadable: string };
}): Promise<z.infer<Form>> {
  const { ANTHROPIC_API_KEY, ANTHROPIC_API_URL } = env();
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY, baseURL: ANTHROPIC_API_URL, timeout: 5 * 60_000 });
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16_000,
      // When this model declines a harmless piece of work, another one gets it in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(form) },
      system,
      messages: [{ role: "user", content }],
    });
    if (response.stop_reason === "refusal") throw new AssistantProblem(words.declined);
    if (response.stop_reason !== "end_turn" || !response.parsed_output) throw new AssistantProblem("The assistant gave no complete answer.", true);
    return response.parsed_output;
  } catch (error) {
    if (error instanceof AssistantProblem) throw error;
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      logError("The key for the assistant is not accepted", error.status);
      throw new AssistantProblem("The assistant is not available. Please tell Inveon.");
    }
    if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.ContentTooLargeError) {
      logError("The assistant refused a request", error.message);
      throw new AssistantProblem(words.unreadable);
    }
    if (error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) {
      throw new AssistantProblem("The assistant is busy.", true);
    }
    if (error instanceof Anthropic.APIError) logError("The assistant could not be asked", `${error.status} ${error.message}`);
    // An answer that does not fit the form can come out right the next time.
    throw new AssistantProblem("The assistant gave no usable answer.", !(error instanceof Anthropic.APIError));
  }
}

/** Runs one job. Gives its result, or what went wrong and when to try again: after 1, 2 and 4 minutes. */
export async function attempt<Result>(tries: number, run: () => Promise<Result>) {
  try {
    return { result: await run(), problem: null, retryAt: null };
  } catch (error) {
    const known = error instanceof AssistantProblem;
    if (!known) logError("The assistant's work failed", error);
    return {
      result: null,
      problem: known ? error.message : "Something went wrong. Please try again.",
      retryAt: known && error.temporary && tries < MAX_ATTEMPTS ? new Date(Date.now() + 60_000 * 2 ** (tries - 1)).toISOString() : null,
    };
  }
}

export const tagged = (tag: string, text: string | null) => (text ? `<${tag}>\n${text}\n</${tag}>\n` : "");
