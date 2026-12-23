"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { handInQuiz, saveAnswer, type Answer } from "@/app/i/[slug]/quizzes/actions";
import type { QuestionKind } from "@/db/schema";
import { Button, Card, Notice } from "./ui";

/** Texts arrive ready, because the page draws the formulas. */
type Question = { id: string; kind: QuestionKind; body: ReactNode; picture: ReactNode; options: ReactNode[]; marks: number; answer: Answer };
type SaveState = "saving" | "saved" | string;

const TYPING_PAUSE_MS = 1200;
const RETRY_MS = 4000;
const NOT_SAVED = "Not saved yet. Check your connection. We keep trying.";
const isEmpty = (answer: Answer) => !answer.chosen?.length && answer.number === null && !answer.written?.trim();
const clock = (seconds: number) => {
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return (parts[0] ? parts : parts.slice(1)).map((part) => String(part).padStart(2, "0")).join(":");
};

/** The questions while a student writes. Every answer is saved by itself, and sent again if the connection drops. */
export function QuizPaper({ slug, quizId, secondsLeft, questions }: {
  slug: string; quizId: string; secondsLeft: number; questions: Question[];
}) {
  const [answers, setAnswers] = useState(() => Object.fromEntries(questions.map((question) => [question.id, question.answer])));
  const [states, setStates] = useState<Record<string, SaveState>>({});
  const [left, setLeft] = useState(secondsLeft);
  const [isEnding, setIsEnding] = useState(false);
  const [problem, setProblem] = useState("");
  // Answers that the server does not have yet.
  const waiting = useRef(new Map<string, Answer>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const ending = useRef(false);

  const send = useCallback(async (id: string): Promise<void> => {
    clearTimeout(timers.current.get(id));
    const answer = waiting.current.get(id);
    if (!answer) return;
    setStates((all) => ({ ...all, [id]: "saving" }));
    try {
      const { error } = await saveAnswer(slug, id, answer);
      // A newer answer may have been given meanwhile. It has its own turn.
      if (waiting.current.get(id) !== answer) return;
      waiting.current.delete(id);
      setStates((all) => ({ ...all, [id]: error ?? "saved" }));
    } catch {
      if (waiting.current.get(id) !== answer) return;
      setStates((all) => ({ ...all, [id]: NOT_SAVED }));
    }
  }, [slug]);

  // Sends again whatever did not arrive. Answers that are still being typed have a timer of their own.
  useEffect(() => {
    const failed = Object.keys(states).filter((id) => states[id] === NOT_SAVED);
    if (failed.length === 0) return;
    const timer = setTimeout(() => failed.forEach((id) => void send(id)), RETRY_MS);
    return () => clearTimeout(timer);
  }, [send, states]);

  const change = (id: string, answer: Answer, pause = 0) => {
    setAnswers((all) => ({ ...all, [id]: answer }));
    waiting.current.set(id, answer);
    clearTimeout(timers.current.get(id));
    if (pause) timers.current.set(id, setTimeout(() => void send(id), pause));
    else void send(id);
  };

  const finish = useCallback(async (timeIsOver: boolean) => {
    if (ending.current) return;
    ending.current = true;
    setIsEnding(true);
    setProblem("");
    await Promise.all([...waiting.current.keys()].map(send));
    if (waiting.current.size > 0 && !timeIsOver) {
      setProblem("Some answers are not saved yet. Check your connection, then hand in again.");
    } else {
      try {
        const state = await handInQuiz(slug, quizId);
        if (!state?.error) return;
        setProblem(state.error);
      } catch {
        setProblem(timeIsOver ? "The time is over. The answers saved so far count." : "This did not reach us. Check your connection, then hand in again.");
      }
    }
    ending.current = false;
    setIsEnding(false);
  }, [quizId, send, slug]);

  useEffect(() => {
    // Counted from the clock and not in steps, because a phone stops timers while its screen is off.
    const end = Date.now() + secondsLeft * 1000;
    const timer = setInterval(() => {
      // Rounded up, so that it never ends before the time is really over.
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(seconds);
      if (seconds === 0) {
        clearInterval(timer);
        void finish(true);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [finish, secondsLeft]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (waiting.current.size > 0) event.preventDefault();
    };
    const running = timers.current;
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      running.forEach(clearTimeout);
    };
  }, []);

  const isOver = left === 0;
  const answered = questions.filter((question) => !isEmpty(answers[question.id])).length;
  return (
    <>
      <div className="sticky top-0 z-10 mb-6 flex items-center justify-between gap-4 rounded-lg border border-stone-300 bg-white px-5 py-3">
        <span className="text-sm">{answered} of {questions.length} answered</span>
        <span role="timer" aria-label="Time left" className={`text-xl font-semibold tabular-nums ${left < 60 ? "text-red-700" : ""}`}>{clock(left)}</span>
      </div>
      <fieldset disabled={isEnding || isOver} className="min-w-0 space-y-6">
        {questions.map((question, index) => (
          <Card key={question.id}>
            <fieldset className="min-w-0">
              <legend className="w-full">
                <span className="mb-1 block text-sm text-stone-600">Question {index + 1}, {question.marks} {question.marks === 1 ? "mark" : "marks"}</span>
                <span id={`text-${question.id}`} className="block font-medium break-words whitespace-pre-wrap">{question.body}</span>
              </legend>
              {question.picture}
              <AnswerInput question={question} answer={answers[question.id]} change={(answer, pause) => change(question.id, answer, pause)} flush={() => void send(question.id)} />
            </fieldset>
            <p role="status" className={`mt-2 min-h-5 text-sm ${["saving", "saved", undefined].includes(states[question.id]) ? "text-stone-600" : "text-red-700"}`}>
              {states[question.id] === "saving" ? "Saving…" : states[question.id] === "saved" ? "Saved" : states[question.id]}
            </p>
          </Card>
        ))}
        <Card className="space-y-4">
          {answered < questions.length && <p>{questions.length - answered === 1 ? "1 question has" : `${questions.length - answered} questions have`} no answer yet.</p>}
          <p className="text-sm text-stone-600">You cannot change anything after you hand in.</p>
          <Button type="button" onClick={() => void finish(false)}>{isEnding ? "Please wait…" : "Hand in my answers"}</Button>
        </Card>
      </fieldset>
      {problem && <div className="mt-4"><Notice tone="error">{problem}</Notice></div>}
    </>
  );
}

function AnswerInput({ question, answer, change, flush }: {
  question: Question; answer: Answer; change: (answer: Answer, pause?: number) => void; flush: () => void;
}) {
  const [typed, setTyped] = useState(answer.number === null ? "" : String(answer.number));
  const labelledBy = `text-${question.id}`;
  const empty: Answer = { chosen: null, number: null, written: null };
  const box = "mt-3 block min-h-11 w-full rounded-md border border-stone-400 bg-white px-3 py-2 text-base";
  if (question.kind === "written") {
    return (
      <textarea
        aria-labelledby={labelledBy} rows={6} maxLength={10_000} className={box} value={answer.written ?? ""}
        onChange={(event) => change({ ...empty, written: event.target.value }, TYPING_PAUSE_MS)} onBlur={flush}
      />
    );
  }
  if (question.kind === "number") {
    const isNumber = typed.trim() === "" || /^-?\d*\.?\d+$/.test(typed.trim());
    return (
      <>
        <input
          aria-labelledby={labelledBy} autoComplete="off" maxLength={18} className={`${box} max-w-xs`} value={typed} aria-invalid={!isNumber}
          onChange={(event) => {
            const text = event.target.value;
            setTyped(text);
            // Something that is no number takes the earlier answer back, so the page never shows one thing and counts another.
            const value = /^-?\d*\.?\d+$/.test(text.trim()) ? Number(text) : null;
            change({ ...empty, number: value }, TYPING_PAUSE_MS);
          }}
          onBlur={flush}
        />
        {!isNumber && <p className="mt-1 text-sm text-red-700">Write only a number, such as 9.8.</p>}
      </>
    );
  }
  const chosen = answer.chosen ?? [];
  const isMany = question.kind === "many";
  return (
    <div className="mt-2">
      {isMany && <p className="text-sm text-stone-600">Choose every right answer.</p>}
      {question.options.map((option, index) => {
        const place = index + 1;
        const isChosen = chosen.includes(place);
        return (
          <label key={place} className="flex min-h-11 items-center gap-3 py-1.5">
            <input
              type={isMany ? "checkbox" : "radio"} name={`answer-${question.id}`} checked={isChosen} className="size-5 shrink-0 accent-teal-700"
              onChange={() => change({ ...empty, chosen: !isMany ? [place] : isChosen ? chosen.filter((other) => other !== place) : [...chosen, place] })}
            />
            <span className="min-w-0 break-words">{option}</span>
          </label>
        );
      })}
      {!isMany && chosen.length > 0 && (
        <button type="button" className="min-h-11 text-sm text-teal-800 underline" onClick={() => change(empty)}>Clear my choice</button>
      )}
    </div>
  );
}
