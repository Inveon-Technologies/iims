import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Formulas } from "@/components/formulas";
import { toDraft } from "@/lib/ai-questions";

const html = (text: string) => renderToStaticMarkup(createElement(Formulas, { text }));

test("formulas between dollar signs are drawn, and amounts of money are not", () => {
  expect(html("Solve $x^2 = 4$ now")).toMatch(/^Solve <span[^>]*>.*<math.*<\/span> now$/s);
  expect(html("$$\\frac{1}{2}$$")).toContain('display="block"');
  for (const plain of ["It costs $5 and $6.", "Only one $ sign", "a $ b $ c"]) expect(html(plain)).toBe(plain);
});

test("a formula with a mistake stays as typed, and nothing in it can add code to the page", () => {
  expect(html("Look: $\\frac{1$ and $y$")).toMatch(/^Look: \$\\frac\{1\$ and <span/);
  expect(html("<b>$x$</b>")).toContain("&lt;b&gt;");
  expect(html('$\\text{<img src=x onerror="alert(1)">}$')).not.toContain("<img");
  expect(html("$\\href{javascript:alert(1)}{x}$")).not.toMatch(/href="javascript/);
});

test("only drafts that the question bank accepts are kept", () => {
  const draft = { kind: "one" as const, question: " Which? ", options: ["a", "b"], right: [2], answer: null, tolerance: 0, explanation: "" };
  expect(toDraft(draft)).toEqual({ kind: "one", body: "Which?", options: ["a", "b"], correct: [2], answer: null, tolerance: 0, explanation: null });
  for (const wrong of [{ right: [] }, { right: [3] }, { right: [0] }, { right: [1, 2] }, { options: ["a"] }, { options: ["a", "a"] }, { options: ["a", " "] }, { question: "" }]) {
    expect(toDraft({ ...draft, ...wrong }), JSON.stringify(wrong)).toBeNull();
  }
  expect(toDraft({ ...draft, kind: "many", right: [2, 1, 2] })?.correct).toEqual([1, 2]);
  expect(toDraft({ ...draft, kind: "number", right: [], options: [] })).toBeNull();
  expect(toDraft({ ...draft, kind: "number", answer: 9.8, tolerance: -1 })).toMatchObject({ options: [], correct: [], answer: 9.8, tolerance: 0 });
});
