import { createServer } from "node:http";

// Stands in for the AI service, so that tests cost nothing and give the same result each time.
// The teacher's note chooses what happens: "refuse", "fail", "cut", "slow", or nothing.

type Asked = { system: string; content: string; body: Record<string, unknown>; key?: string };
export const asked: Asked[] = [];

export function startFakeAi(port = 0) {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", async () => {
      if (req.method !== "POST") return void res.end("ok");
      const body = JSON.parse(raw) as { system: string; model: string; messages: { content: string }[] };
      const content = body.messages[0]!.content;
      asked.push({ system: body.system, content, body, key: String(req.headers["x-api-key"] ?? req.headers.authorization) });
      const checking = body.system.startsWith("You check");
      const note = checking ? "" : (content.split("<note>")[1] ?? "");
      if (note.includes("fail")) { res.writeHead(400, { "content-type": "application/json" }); return void res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "bad" } })); }
      if (note.includes("slow")) await new Promise((r) => setTimeout(r, 3000));
      const tag = note.match(/tag-\w+/)?.[0] ?? "tag-none";
      const count = checking ? content.split(/Question \d+ \(/).length - 1 : Number(content.match(/Write (\d+)/)![1]);
      const numerical = content.includes("numerical)") || content.includes("one number");
      const reply = checking
        // The check disagrees about question 2 only.
        ? { answers: Array.from({ length: count }, (_, i) => ({ number: i + 1, correct: numerical ? [] : [i === 1 ? "C" : "B"], numeric_answer: numerical ? (i === 1 ? 9 : 5) : null, problem: "" })) }
        : { questions: Array.from({ length: count }, (_, i) => ({ topic: "", stem: `Drafted ${tag} ${i + 1}: find $\\frac{1}{2}mv^2$ when $m = ${i + 1}$ kg`, options: numerical ? [] : ["$1$ J", "$2$ J", "$3$ J", "$4$ J"], correct: numerical ? [] : ["B"], numeric_answer: numerical ? 5 : null, explanation: "Use $E = \\frac{1}{2}mv^2$." })) };
      const stop = note.includes("refuse") ? "refusal" : note.includes("cut") ? "max_tokens" : "end_turn";
      const usage = { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send("message_start", { message: { id: "msg_test", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } });
      if (stop !== "refusal") {
        send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        send("content_block_delta", { index: 0, delta: { type: "text_delta", text: JSON.stringify(reply) } });
        send("content_block_stop", { index: 0 });
      }
      send("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { ...usage, output_tokens: 2000 } });
      send("message_stop", {});
      res.end();
    });
  });
  return new Promise<{ url: string; close: () => void }>((done) => server.listen(port, "127.0.0.1", () => { const a = server.address(); done({ url: `http://127.0.0.1:${typeof a === "object" ? a!.port : port}`, close: () => server.close() }); }));
}

if (process.argv[2] === "--port") void startFakeAi(Number(process.argv[3]));
