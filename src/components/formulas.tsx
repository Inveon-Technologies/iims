import { renderToString } from "katex";
import { Fragment } from "react";

// A formula stands between two dollar signs with no space inside them, so "$5 and $6" stays as it is.
const FORMULA = /\$\$(.+?)\$\$|\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/gs;

function draw(formula: string, isBlock: boolean) {
  try {
    // MathML needs no fonts or styles of its own, and screen readers can read it. Links and pictures in formulas are not allowed.
    return renderToString(formula, { output: "mathml", displayMode: isBlock, throwOnError: true, trust: false, maxSize: 20, maxExpand: 200 });
  } catch {
    return null;
  }
}

/** Text in which formulas written as $x^2$ are drawn. One with a mistake is shown as it was typed. */
export function Formulas({ text }: { text: string }) {
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(FORMULA)) {
    const html = draw(match[1] ?? match[2], match[1] !== undefined);
    if (html === null) continue;
    parts.push(<Fragment key={end}>{text.slice(end, match.index)}</Fragment>);
    parts.push(<span key={`f${match.index}`} className="max-w-full overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />);
    end = match.index + match[0].length;
  }
  return <>{parts}{text.slice(end)}</>;
}
