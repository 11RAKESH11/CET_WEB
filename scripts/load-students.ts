import https from "node:https";

// One share of the students in the load test. Started by load.ts.

export type Student = { cookie: string; testId: string; questions: string[] };
type Working = Student & { attempt?: string; answers: Map<string, string>; seq: number };
export type Report = { times: Record<string, number[]>; failed: Record<string, number>; firstProblem: string; waited: Record<string, number>; sent: { attempt: string; answers: [string, string][] }[] };

const base = new URL(process.argv[2]!);
const agent = new https.Agent({ keepAlive: true, maxSockets: Infinity, rejectUnauthorized: false });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const times: Report["times"] = {}, failed: Report["failed"] = {}, waited: Report["waited"] = {};
let firstProblem = "";
let students: Working[] = [];
let files: string[] = [];

function once(s: Student, kind: string, path: string, body?: unknown, keep = true): Promise<{ status: number; text: string }> {
  const began = performance.now();
  return new Promise((done) => {
    const finish = (status: number, text: string) => {
      if (status === 503) { waited[kind] = (waited[kind] ?? 0) + 1; return done({ status, text }); }
      (times[kind] ??= []).push(performance.now() - began);
      if (status !== 200) { failed[kind] = (failed[kind] ?? 0) + 1; firstProblem ||= `${kind}: ${status} ${text.slice(0, 200)}`; }
      done({ status, text });
    };
    const req = https.request(new URL(path, base), { agent, method: body ? "POST" : "GET", timeout: 15_000, headers: { cookie: s.cookie, "accept-encoding": keep ? "identity" : "gzip", ...(body ? { "content-type": "application/json", "sec-fetch-site": "same-origin" } : {}) } }, (res) => {
      const parts: Buffer[] = [];
      if (keep) res.on("data", (d) => parts.push(d)); else res.resume();
      res.on("end", () => finish(res.statusCode ?? 0, Buffer.concat(parts).toString()));
      res.on("error", (e) => finish(0, String(e)));
    });
    req.on("timeout", () => req.destroy(new Error("no answer in 15 s")));
    req.on("error", (e) => finish(0, String(e)));
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
/** Like the exam screen, keeps trying until it gets through. */
async function send(s: Working, kind: string, path: string, body: unknown) {
  const began = performance.now();
  for (let n = 0; ; n++) {
    const r = await once(s, kind, path, body);
    if (r.status === 200) {
      (times[`${kind}, with waiting`] ??= []).push(performance.now() - began);
      return JSON.parse(r.text);
    }
    if (n === 20) throw new Error(`Gave up: ${kind} ${r.status}`);
    await sleep(kind === "start" ? 1000 + Math.random() * 2000 : Math.min(1000 * 2 ** (n + 1), 15_000) * (0.7 + Math.random() * 0.6));
  }
}
/** Everyone does it at a random moment within these seconds. */
const spread = (seconds: number, run: (s: Working) => Promise<unknown>) => Promise.all(students.map(async (s) => { await sleep(Math.random() * seconds * 1000); return run(s); }));

const answer = (s: Working) => {
  const q = s.questions[s.answers.size % s.questions.length]!;
  const choice = "abcd"[Math.floor(Math.random() * 4)]!;
  s.answers.set(q, choice);
  return { q, r: [choice], m: false, s: ++s.seq, t: 20_000 };
};

const steps: Record<string, (seconds: number) => Promise<unknown>> = {
  open: async (seconds) => {
    const page = await once(students[0]!, "first page", `/exam/${students[0]!.testId}`);
    files = [...new Set([...page.text.matchAll(/\/_next\/static\/[^"'\\ ]+\.(?:js|css)/g)].map((m) => m[0]))];
    await spread(seconds, async (s) => {
      await once(s, "home page", "/student");
      await once(s, "test page", `/exam/${s.testId}`);
      for (const f of files) await once(s, "page files", f, undefined, false);
    });
  },
  start: (seconds) => spread(seconds, async (s) => { s.attempt = (await send(s, "start", "/api/exam/start", { testId: s.testId, device: "load-device" })).attemptId; }),
  work: (seconds) => Promise.all(students.map(async (s) => {
    const end = Date.now() + (seconds - 5) * 1000;
    await sleep(Math.random() * 20_000);
    for (; Date.now() < end; await sleep(20_000 * (0.8 + Math.random() * 0.4))) await send(s, "save", `/api/exam/${s.attempt}`, { device: "load-device", answers: [answer(s)] });
  })),
  submit: (seconds) => spread(seconds, (s) => send(s, "submit", `/api/exam/${s.attempt}`, { device: "load-device", answers: [answer(s), answer(s)], submit: true })),
};

process.on("message", async (m: { step: string; seconds: number; students?: Student[] }) => {
  if (m.students) return void (students = m.students.map((s) => ({ ...s, answers: new Map(), seq: 0 })));
  await steps[m.step]!(m.seconds);
  process.send!({ times, failed, waited, firstProblem, sent: m.step === "submit" ? students.map((s) => ({ attempt: s.attempt, answers: [...s.answers] })) : [] });
});
