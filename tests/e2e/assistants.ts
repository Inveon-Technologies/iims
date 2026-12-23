/** Stand-ins for Meta's lead forms and for the Claude API. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { MAIL_DIR } from "./mail";

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const answer = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
};

/** Knows one token, and gives the same person for every lead. Leads whose ID starts with 9 have no phone number. */
export function startMeta(port: number) {
  createServer(async (request, response) => {
    await readBody(request);
    const token = request.headers.authorization;
    if (token !== "Bearer owner-token-from-meta" && token !== "Bearer page-token") return answer(response, 400, { error: { code: 190 } });
    const [id, action] = request.url!.split("?")[0].slice(1).split("/");
    if (action === "subscribed_apps") return answer(response, 200, { success: true });
    if (request.url!.includes("access_token")) return answer(response, 200, { id, name: "Bright Page", access_token: "page-token" });
    if (!request.url!.includes("field_data")) return answer(response, 200, { id });
    const phone = id.startsWith("9") ? [] : [{ name: "phone_number", values: ["+919812345678"] }];
    answer(response, 200, {
      id, platform: "ig",
      field_data: [{ name: "full_name", values: [id.startsWith("9") ? "Neha Nophone" : "Isha Instagram"] }, ...phone, { name: "which_time_suits_you?", values: ["Evening"] }],
    });
  }).listen(port, "127.0.0.1");
}

/** Two questions, with one that the app has to throw away because its right option does not exist. */
const drafts = {
  questions: [
    { kind: "one", question: "What is $x$ in $2x = 10$?", options: ["2", "5", "8", "20"], right: [2], answer: null, tolerance: 0, explanation: "Divide both sides by $2$." },
    { kind: "one", question: "This one has no right option.", options: ["a", "b"], right: [7], answer: null, tolerance: 0, explanation: "" },
    { kind: "number", question: "What is $\\sqrt{81}$?", options: [], right: [], answer: 9, tolerance: 0, explanation: "$9^2 = 81$." },
  ],
};

/** Saves each request, and suggests the same marks for all work. With criteria it is sure, and gives full marks. */
export function startClaude(port: number) {
  createServer(async (request, response) => {
    const body = JSON.parse(await readBody(request));
    const text = JSON.stringify(body.messages);
    await mkdir(MAIL_DIR, { recursive: true });
    await appendFile(path.join(MAIL_DIR, `claude-${/<task>\\n(.+?)\\n/.exec(text)?.[1].replace(/\W/g, "-")}.txt`), JSON.stringify(body));
    const suggestion = {
      points: [
        { part: "Question 1", marks: 8, out_of: 10, reason: "The loop is right, but the last value is missing." },
        { part: "Question 2", marks: 6.5, out_of: 10, reason: "The method is right with a mistake in step 3." },
      ],
      marks: 14.5, is_sure: false, look_at: "The second line on the photo is hard to read.",
      feedback: "Your loops are clear and easy to read. Look again at step 3 of question 2.",
    };
    const criteria = /<criteria>\\n(.+?)\\n<\/criteria>/.exec(text)?.[1].split("\\n").map((line) => ({ part: line.split(": ")[0], marks: Number(line.split(": ")[1]) }));
    const sure = criteria && {
      ...suggestion, is_sure: true, look_at: "", marks: criteria.reduce((sum, { marks }) => sum + marks, 0),
      points: criteria.map((item) => ({ ...item, out_of: item.marks, reason: "Complete." })),
    };
    const result = text.includes("<how_many>") ? drafts : (sure ?? suggestion);
    answer(response, 200, {
      id: "msg_test", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
      content: [{ type: "text", text: JSON.stringify(result) }], usage: { input_tokens: 100, output_tokens: 50 },
    });
  }).listen(port, "127.0.0.1");
}
