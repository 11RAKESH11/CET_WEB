import type { Paper, PaperQuestion, PaperSection, SavedAnswer } from "@/db/schema";
import { arrange } from "./order";

/**
 * Runs one student's test in the browser.
 * An answer is written to this device first, then sent until the server confirms it.
 */

type Kept = {
  attemptId: string; seed: number; deadline: number;
  /** Server clock minus this device's clock. */
  offset: number;
  answers: Record<string, SavedAnswer>;
  /** The last change to each question that the server confirmed. */
  sent: Record<string, number>;
  seq: number; at: number; events: ("tab_hidden" | "fullscreen_left")[]; submitting: boolean;
};
type Result = { score: number; maxScore: number };
export type View = "loading" | "lobby" | "other_device" | "running" | "moved" | "finished";
export type Link = "ok" | "offline" | "signed_out" | "refused";
export type Item = { section: PaperSection; q: PaperQuestion };
export type Snapshot = {
  view: View; link: Link; error?: string; busy: boolean; inLine: boolean; canContinue: boolean; items: Item[]; at: number; answers: Record<string, SavedAnswer>;
  unsent: number; submitting: boolean; timeUp: boolean; onDevice: boolean; late: number; result?: Result; title: string;
};

const PREFIX = "exam:";
const read = <T>(key: string): T | undefined => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined; } catch { return; }
};
function deviceId() {
  const kept = read<string>("device");
  if (kept) return kept;
  const id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
  try { localStorage.setItem("device", JSON.stringify(id)); } catch { /* A private window. The ID then lasts until this page closes. */ }
  return id;
}
const post = (path: string, body: unknown, keepalive = false) =>
  fetch(`/api/exam/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive, signal: AbortSignal.timeout(15_000) });
const unsentIn = (k: Kept) => Object.values(k.answers).filter((a) => a.s > (k.sent[a.q] ?? 0));
// A lone minus sign or decimal point is not a number yet.
const answered = (a?: SavedAnswer) => !!a?.r.length && !/^[-.]*$/.test(a.r[0]!);
export { answered as isAnswered };

function forget(key: string) {
  localStorage.removeItem(key);
  localStorage.removeItem(`${key}:paper`);
}

/** Sends answers left on this device by a test that closed before they could go. */
export async function sendLeftovers(studentId: string, except?: string) {
  let keys: string[] = [];
  try { keys = Object.keys(localStorage).filter((k) => k.startsWith(`${PREFIX}${studentId}:`) && !k.endsWith(":paper") && k !== except); } catch { return; }
  for (const key of keys) {
    const kept = read<Kept>(key);
    if (!kept) continue;
    try {
      const response = await post(kept.attemptId, { device: deviceId(), answers: unsentIn(kept), events: [], submit: kept.submitting });
      const reply = response.ok ? await response.json() : undefined;
      // "saved" means the test is still running, so its page keeps the record.
      if (reply && reply.kind !== "saved") forget(key);
    } catch { /* No connection. The next visit tries again. */ }
  }
}

export class ExamSession {
  private key: string;
  private device = "";
  private kept?: Kept;
  private items: Item[] = [];
  private title = "";
  private view: View = "loading";
  private link: Link = "ok";
  private error?: string;
  private busy = false;
  /** The server is full for a moment, and this page keeps asking. */
  private inLine = false;
  private onDevice = true;
  private late = 0;
  private result?: Result;
  private failures = 0;
  private sending = false;
  private timer?: ReturnType<typeof setTimeout>;
  private lastContact = 0;
  private clock = { server: 0, perf: 0, date: 0 };
  private since = 0;
  private release?: () => void;
  private listeners = new Set<() => void>();
  private snapshot: Snapshot = { view: "loading", link: "ok", busy: false, inLine: false, canContinue: false, items: [], at: 0, answers: {}, unsent: 0, submitting: false, timeUp: false, onDevice: true, late: 0, title: "" };

  constructor(private studentId: string, private testId: string, private strict: boolean) {
    this.key = `${PREFIX}${studentId}:${testId}`;
  }

  subscribe = (run: () => void) => { this.listeners.add(run); return () => void this.listeners.delete(run); };
  get = () => this.snapshot;
  private notify() {
    const k = this.kept;
    this.snapshot = {
      view: this.view, link: this.link, error: this.error, busy: this.busy, inLine: this.inLine, canContinue: !!k, items: this.items, at: k?.at ?? 0, answers: k?.answers ?? {}, unsent: k ? unsentIn(k).length : 0,
      submitting: !!k?.submitting, timeUp: this.view === "running" && this.remaining() <= 0, onDevice: this.onDevice, late: this.late, result: this.result, title: this.title,
    };
    this.listeners.forEach((run) => run());
  }

  /** Call once the page is on screen. Returns a function that stops everything. */
  open() {
    this.device = deviceId();
    this.kept = read<Kept>(this.key);
    this.view = "lobby";
    this.notify();
    void sendLeftovers(this.studentId, this.key);
    const tick = setInterval(() => this.tick(), 1000);
    const online = () => this.view === "running" && this.sendSoon(0);
    document.addEventListener("visibilitychange", this.visibility);
    document.addEventListener("fullscreenchange", this.fullscreen);
    window.addEventListener("online", online);
    return () => {
      clearInterval(tick);
      clearTimeout(this.timer);
      document.removeEventListener("visibilitychange", this.visibility);
      document.removeEventListener("fullscreenchange", this.fullscreen);
      window.removeEventListener("online", online);
      this.release?.();
    };
  }

  // ---- time. The server's clock counts. This is only an estimate between replies.
  private setClock(now: number, deadline: number) {
    this.clock = { server: now, perf: performance.now(), date: Date.now() };
    if (this.kept) Object.assign(this.kept, { deadline, offset: now - Date.now() });
  }
  remaining() {
    if (!this.kept) return 0;
    const { server, perf, date } = this.clock;
    // One of these clocks may stop while a device sleeps, so use whichever moved more.
    return this.kept.deadline - (server + Math.max(performance.now() - perf, Date.now() - date));
  }
  private tick() {
    if (this.view !== "running" || !this.kept) return;
    if (this.remaining() <= 0 && !this.snapshot.timeUp) {
      this.countTime();
      this.persist();
      this.notify();
      // Ask the server first, in case the teacher gave more time. Spread out, because everybody's time ends together.
      this.sendSoon(Math.random() * 4000);
    } else if (!this.timer && !this.sending && performance.now() - this.lastContact > 60_000) this.sendSoon(0);
  }

  // ---- starting
  async start(options: { code?: string; takeOver?: boolean } = {}) {
    if (this.busy) return;
    if (this.strict) document.documentElement.requestFullscreen?.().catch(() => {});
    this.busy = true;
    this.error = undefined;
    this.notify();
    try {
      if (await this.openElsewhere()) throw new Error("This test is already open in another tab. Go back to that tab.");
      const ask = () => post("start", { testId: this.testId, device: this.device, code: options.code ?? "", takeOver: !!options.takeOver }).catch(() => undefined);
      let response = await ask();
      // About two minutes. Someone who already has the paper carries on without waiting.
      for (let n = 0; response?.status === 503 && !this.kept && n < 15; n++) {
        this.inLine = true;
        this.notify();
        await new Promise((r) => setTimeout(r, 1000 + Math.random() * 2000));
        response = await ask();
      }
      if (response?.status === 503 && !this.kept) throw new Error("The site is very busy. Press the button again.");
      if (!response || response.status >= 500) {
        const paper = read<Paper>(`${this.key}:paper`);
        if (!this.kept || !paper) throw new Error("No connection. Check your internet and press the button again.");
        // Reopened without internet: carry on from what this device holds.
        this.clock = { server: Date.now() + this.kept.offset, perf: performance.now(), date: Date.now() };
        this.link = "offline";
        this.begin(paper);
      } else {
        const reply = await response.json();
        if (response.status === 401) throw new Error("You are signed out. Sign in again, then come back to this test. Your answers are kept.");
        if (!response.ok) {
          // The test may have ended while this device was off. Hand in what is still here.
          if (this.kept && (await this.handIn())) return;
          throw new Error(reply.error);
        }
        if (reply.kind === "other_device") this.view = "other_device";
        else await this.adopt(reply);
      }
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.release?.();
    } finally {
      this.busy = false;
      this.inLine = false;
      this.notify();
    }
  }
  private async adopt(reply: { attemptId: string; seed: number; now: number; deadline: number; answers: SavedAnswer[]; paper: Paper }) {
    const old = this.kept?.attemptId === reply.attemptId ? this.kept : undefined;
    if (this.kept && !old) await sendLeftovers(this.studentId);
    const answers = Object.fromEntries(reply.answers.map((a) => [a.q, a]));
    const sent = Object.fromEntries(reply.answers.map((a) => [a.q, a.s]));
    for (const a of Object.values(old?.answers ?? {})) if (a.s > (sent[a.q] ?? 0)) answers[a.q] = a;
    this.kept = {
      attemptId: reply.attemptId, seed: reply.seed, deadline: reply.deadline, offset: 0, answers, sent, seq: Math.max(old?.seq ?? 0, 0, ...reply.answers.map((a) => a.s)), at: old?.at ?? 0, events: old?.events ?? [], submitting: old?.submitting ?? false,
    };
    this.setClock(reply.now, reply.deadline);
    this.keep(`${this.key}:paper`, reply.paper);
    this.link = "ok";
    this.lastContact = performance.now();
    this.begin(reply.paper);
  }
  private begin(paper: Paper) {
    this.title = paper.title;
    this.items = arrange(paper, this.kept!.seed).flatMap((section) => section.questions.map((q) => ({ section, q })));
    this.kept!.at = Math.min(this.kept!.at, this.items.length - 1);
    this.view = "running";
    this.since = performance.now();
    this.persist();
    if (this.kept!.submitting || unsentIn(this.kept!).length || this.link === "offline") this.sendSoon(0);
  }
  private async handIn() {
    const k = this.kept!;
    const response = await post(k.attemptId, { device: this.device, answers: unsentIn(k), events: [], submit: k.submitting }).catch(() => undefined);
    const reply = response?.ok ? await response.json() : undefined;
    if (!reply || reply.kind === "saved") return false;
    this.close(reply);
    return true;
  }
  /** Two tabs would overwrite each other. The browser frees this lock when a tab closes. */
  private async openElsewhere() {
    if (this.release || !navigator.locks) return false;
    return new Promise<boolean>((done) => {
      navigator.locks.request(this.key, { signal: AbortSignal.timeout(2000) }, () => new Promise<void>((free) => {
        this.release = () => { this.release = undefined; free(); };
        done(false);
      })).catch(() => done(true));
    });
  }

  // ---- answering
  private keep(key: string, value: unknown) {
    try { localStorage.setItem(key, JSON.stringify(value)); this.onDevice = true; } catch { this.onDevice = false; }
  }
  private persist() { if (this.kept) this.keep(this.key, this.kept); }
  private canAnswer() { return this.view === "running" && !!this.kept && !this.kept.submitting && this.remaining() > 0; }

  private change(q: string, changes: Partial<SavedAnswer>) {
    const k = this.kept!;
    k.answers = { ...k.answers, [q]: { q, r: [], m: false, t: 0, ...k.answers[q], ...changes, s: ++k.seq } };
  }
  /** Adds the time spent on the question now on screen. */
  private countTime() {
    const k = this.kept;
    if (!k || k.submitting) return;
    const spent = Math.round(performance.now() - this.since);
    this.since = performance.now();
    const q = this.items[k.at]!.q.id;
    if (spent >= 1000 || !k.answers[q]) this.change(q, { t: Math.min((k.answers[q]?.t ?? 0) + Math.max(spent, 0), 86_400_000) });
  }
  answer(r: string[]) {
    if (!this.canAnswer()) return;
    const k = this.kept!;
    const { section, q } = this.items[k.at]!;
    const done = this.items.filter((i) => i.section.id === section.id && i.q.id !== q.id && answered(k.answers[i.q.id])).length;
    this.error = undefined;
    if (r.length && section.maxAnswers && done >= section.maxAnswers) {
      this.error = `You can answer only ${section.maxAnswers} questions in ${section.name}. Clear another answer first.`;
      return this.notify();
    }
    this.countTime();
    this.change(q.id, { r });
    this.persist();
    this.notify();
    this.sendSoon(1500);
  }
  mark() {
    if (!this.canAnswer()) return;
    const q = this.items[this.kept!.at]!.q.id;
    this.change(q, { m: !this.kept!.answers[q]?.m });
    this.persist();
    this.notify();
    this.sendSoon(1500);
  }
  go(at: number) {
    if (this.view !== "running" || !this.items[at] || this.kept!.submitting) return;
    if (this.remaining() > 0) this.countTime();
    this.kept!.at = at;
    this.error = undefined;
    this.persist();
    this.notify();
    this.sendSoon(3000);
  }
  submit() {
    if (!this.kept || this.view !== "running") return;
    this.countTime();
    this.kept.submitting = true;
    this.persist();
    this.notify();
    this.sendSoon(0);
  }

  private visibility = () => {
    if (this.view !== "running" || !this.kept) return;
    if (document.visibilityState === "visible") {
      this.since = performance.now();
      return this.sendSoon(0);
    }
    if (this.remaining() > 0) this.countTime();
    if (this.strict && !this.kept.submitting) this.kept.events.push("tab_hidden");
    this.persist();
    // The page may be closed next. Repeats are harmless, so this does not wait for a send already under way.
    const answers = unsentIn(this.kept).slice(0, 300);
    if (answers.length) void post(this.kept.attemptId, { device: this.device, answers, events: [] }, true).catch(() => {});
  };
  private fullscreen = () => {
    if (this.strict && this.view === "running" && !this.kept?.submitting && !document.fullscreenElement) {
      this.kept!.events.push("fullscreen_left");
      this.persist();
      this.sendSoon(1500);
    }
    this.notify();
  };

  // ---- sending
  private due = 0;
  private sendSoon(ms: number) {
    const due = performance.now() + ms;
    if (this.timer && this.due <= due) return;
    clearTimeout(this.timer);
    this.due = due;
    this.timer = setTimeout(() => { this.timer = undefined; void this.send(); }, ms);
  }
  private async send() {
    const k = this.kept;
    if (!k || this.view !== "running" || this.sending) return;
    this.sending = true;
    const answers = unsentIn(k);
    const events = k.events.slice(0, 50);
    try {
      const response = await post(k.attemptId, { device: this.device, answers, events, submit: k.submitting });
      if (!response.ok) {
        this.link = response.status === 401 || response.status === 404 ? "signed_out" : response.status < 500 && response.status !== 429 ? "refused" : "offline";
        throw new Error();
      }
      const reply = await response.json();
      this.failures = 0;
      this.link = "ok";
      this.lastContact = performance.now();
      if (reply.kind !== "saved") return this.close(reply);
      for (const a of answers) k.sent[a.q] = Math.max(k.sent[a.q] ?? 0, a.s);
      k.events.splice(0, events.length);
      this.setClock(reply.now, reply.deadline);
      if (this.remaining() <= 0 && !k.submitting) {
        k.submitting = true;
        this.sendSoon(Math.random() * 12_000);
      } else if (k.submitting) this.sendSoon(0);
      else if (unsentIn(k).length) this.sendSoon(1500);
      this.persist();
    } catch {
      if (this.link === "ok") this.link = "offline";
      this.failures++;
      this.sendSoon(Math.min(1000 * 2 ** this.failures, 15_000) * (0.7 + Math.random() * 0.6));
    } finally {
      this.sending = false;
      this.notify();
    }
  }
  private close(reply: { kind: "moved" | "finished"; late?: number; result?: Result }) {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.late = reply.late ?? 0;
    this.result = reply.result;
    this.view = reply.kind;
    this.kept = undefined;
    forget(this.key);
    this.release?.();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    if (reply.kind === "finished" && "caches" in window) void caches.delete("exam");
    this.notify();
  }
}
