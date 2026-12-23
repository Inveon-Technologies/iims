import { Sparkles } from "lucide-react";
import { ActionForm } from "./action-form";
import { RefreshWhileWaiting } from "./refresh";
import { Badge, ButtonLink, Card } from "./ui";
import type { submissions, workChecks } from "@/db/schema";
import { currentCheck, type Check } from "@/lib/checks";
import type { FormState } from "@/lib/forms";

type Action = () => Promise<FormState>;

const isOpen = (status?: string) => status === "waiting" || status === "working";

/** The suggestion for one student's work. The teacher takes it over into the form, and changes it there. */
export function AiCheck({ check, maxMarks, isUsed, canAsk, action }: {
  check?: typeof workChecks.$inferSelect; maxMarks: number; isUsed: boolean; canAsk: boolean; action: Action;
}) {
  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Sparkles aria-hidden className="size-5 text-teal-800" />AI assistant</h2>
      {isOpen(check?.status) && (
        <>
          <p role="status">Checking this work. It usually takes a minute or two, and you can go on meanwhile.</p>
          <RefreshWhileWaiting />
        </>
      )}
      {check?.status === "done" && (
        <>
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-2xl font-bold tabular-nums">{check.marks} of {maxMarks}</span>
            <Badge tone={check.isSure ? "normal" : "alert"}>{check.isSure ? "Suggestion" : "Suggestion, not sure"}</Badge>
          </p>
          {check.reasons && (
            <details open={!check.isSure}>
              <summary className="cursor-pointer py-1.5 text-sm font-semibold">Why these marks</summary>
              <p className="text-sm break-words whitespace-pre-line">{check.reasons}</p>
            </details>
          )}
          {isUsed ? (
            <p className="text-sm text-stone-600">The suggestion is in the form below. Read the work, change what you like, and return it.</p>
          ) : (
            <ButtonLink href="?suggestion=1" variant="secondary" replace scroll={false}>Use this suggestion</ButtonLink>
          )}
          <p className="text-sm text-stone-600">It can be wrong. The student sees nothing until you return the work.</p>
        </>
      )}
      {check?.status === "failed" && <p className="text-red-700">{check.problem}</p>}
      {canAsk && (!check || check.status === "failed") && (
        <>
          {!check && <p className="text-sm text-stone-600">It reads the work and suggests marks and comments. You decide.</p>}
          <ActionForm action={action} submit={check ? "Try again" : "Check with AI"} variant="secondary" />
        </>
      )}
    </Card>
  );
}

/** Asks for a check of everything that waits for marks. */
export function CheckAll({ works, checks, action }: { works: (typeof submissions.$inferSelect)[]; checks: Check[]; action: Action }) {
  const waiting = works.filter((work) => work.status === "handed_in");
  const running = waiting.filter((work) => isOpen(currentCheck(work, checks)?.status)).length;
  const left = waiting.filter((work) => [undefined, "failed"].includes(currentCheck(work, checks)?.status)).length;
  if (running + left === 0) return null;
  return (
    <div className="my-3 rounded-xl bg-stone-100 p-4">
      {running > 0 ? (
        <>
          <p role="status">The AI assistant is checking {running === 1 ? "1 student's work" : `the work of ${running} students`}.</p>
          <RefreshWhileWaiting />
        </>
      ) : (
        <>
          <p className="mb-3 text-sm">The AI assistant can suggest marks for {left === 1 ? "1 student" : `${left} students`}. You check each one before it is returned.</p>
          <ActionForm action={action} submit="Check all with AI" variant="secondary" />
        </>
      )}
    </div>
  );
}
