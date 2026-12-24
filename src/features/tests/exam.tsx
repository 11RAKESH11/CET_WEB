"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Content, picturesIn } from "@/components/content";
import { ExamSession, isAnswered, type Item, type Snapshot } from "./exam-session";
import { minutes, rulesText } from "./labels";

export type ExamInfo = {
  id: string; title: string; mode: "practice" | "strict"; durationMinutes: number; opens: string; closes: string; opensIn: number; state: "upcoming" | "open" | "in_progress" | "done" | "missed";
  needsCode: boolean; instructions: string; result?: { score: number; maxScore: number };
};
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
};

/** Stores this page, its code and its pictures, so that the test can reopen without internet. */
async function prepareOffline(items: Item[]) {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/exam/" });
    await navigator.serviceWorker.ready;
    document.fonts.forEach((f) => { if (f.family.includes("KaTeX")) void f.load().catch(() => {}); });
    const cache = await caches.open("exam");
    const code = performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.includes("/_next/static/"));
    const tags = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>("script[src], link[rel=stylesheet]")].map((e) => ("src" in e ? e.src : e.href)).filter((n) => n.includes("/_next/static/"));
    const pictures = items.flatMap(({ q }) => [q.stem, ...q.options.map((o) => o.text)].flatMap(picturesIn));
    await Promise.allSettled([location.pathname, ...new Set([...code, ...tags, ...pictures])].map((url) => cache.add(url)));
  } catch { /* The test still works. Only reopening without internet does not. */ }
}

const Notice = ({ children, bad }: { children: React.ReactNode; bad?: boolean }) => <p className={`rounded-md px-3 py-2 ${bad ? "bg-bad-tint text-bad" : "bg-tint text-brand-dark"}`}>{children}</p>;
const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-5 px-4 py-10"><h1 className="wrap-anywhere">{title}</h1>{children}</main>;
// A full page load, so the offline worker looks after the next page too.
const Home = () => <a href="/student" className="btn-quiet self-start">Back to my tests</a>;

export function Exam({ info, studentId }: { info: ExamInfo; studentId: string }) {
  const [session] = useState(() => new ExamSession(studentId, info.id, info.mode === "strict"));
  const s = useSyncExternalStore(session.subscribe, session.get, session.get);
  useEffect(() => session.open(), [session]);
  const running = s.view === "running";
  useEffect(() => { if (running) void prepareOffline(session.get().items); }, [running, session]);

  if (s.view === "running") return s.submitting || s.timeUp ? <Sending s={s} /> : <Paper s={s} session={session} strict={info.mode === "strict"} />;
  if (s.view === "moved") return <Panel title="This test is open on another device"><p>Carry on there. Answers this device had not sent yet were passed to your teacher.</p><Home /></Panel>;
  if (s.view === "finished") return (
    <Panel title="Your test is submitted">
      {s.result ? <p className="text-xl">You scored <strong>{s.result.score}</strong> out of {s.result.maxScore}.</p> : <p>Your teacher will release the marks.</p>}
      {s.late > 0 && <Notice bad>{s.late === 1 ? "1 answer" : `${s.late} answers`} reached us after time ran out. Your teacher can see them and decides whether they count.</Notice>}
      <div className="flex flex-wrap gap-3">{s.result && <a href={`/student/results/${info.id}`} className="btn">See answers</a>}<Home /></div>
    </Panel>
  );
  if (s.view === "other_device") return (
    <Panel title="Continue on this device?"><p>You started this test on another device or browser. If you continue here, it stops there. Your teacher can see that you changed device.</p>
      {s.error && <Notice bad>{s.error}</Notice>}
      <div className="flex flex-wrap gap-3"><button className="btn" disabled={s.busy} onClick={() => void session.start({ takeOver: true })}>Continue here</button><Home /></div>
    </Panel>
  );
  return <Lobby s={s} session={session} info={info} />;
}

function Lobby({ s, session, info }: { s: Snapshot; session: ExamSession; info: ExamInfo }) {
  const [wait, setWait] = useState(info.opensIn);
  const [code, setCode] = useState("");
  useEffect(() => {
    if (info.opensIn <= 0) return;
    const from = performance.now();
    const timer = setInterval(() => setWait(info.opensIn - (performance.now() - from)), 500);
    return () => clearInterval(timer);
  }, [info.opensIn]);
  const going = s.canContinue || info.state === "in_progress";
  const over = !going && (info.state === "done" || info.state === "missed");
  const strict = info.mode === "strict";
  return (
    <Panel title={info.title}>
      <p className="text-soft">{minutes(info.durationMinutes)}. Open from {info.opens} to {info.closes}.</p>
      {info.result && <p>Your best score: <strong>{info.result.score}</strong> out of {info.result.maxScore}.</p>}
      {over ? <p>{info.state === "missed" ? "This test has closed. You did not take it." : info.result ? "You have finished this test." : "You have finished this test. Your teacher will release the marks."}</p> : (
        <>
          {info.instructions && <p className="whitespace-pre-line">{info.instructions}</p>}
          <ul className="list-disc space-y-1 pl-5">
            <li>The clock keeps running if you close this page. You can come back and continue.</li>
            <li>Your answers are kept on this device if the internet stops.</li>
            {strict && <li>You can take this test once. Your teacher sees if you leave the page.</li>}
          </ul>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void session.start({ code }); }}>
            {info.needsCode && !going && <label className="block max-w-xs"><span className="label">Access code from your invigilator</span><input className="input" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={20} autoComplete="off" /></label>}
            <div aria-live="polite">{s.error && <Notice bad>{s.error}</Notice>}{s.inLine && <Notice>Many students are starting now, so you are in line. Keep this page open. Your time has not started.</Notice>}</div>
            <button className="btn" disabled={s.view === "loading" || s.busy || (!going && wait > 0)}>{s.busy ? "Please wait…" : going ? "Continue test" : wait > 0 ? `Opens in ${clock(wait)}` : "Start test"}</button>
          </form>
        </>
      )}
      <div className="flex flex-wrap gap-3">{info.result && <a href={`/student/results/${info.id}`} className="btn-quiet">See answers</a>}<Home /></div>
    </Panel>
  );
}

function Sending({ s }: { s: Snapshot }) {
  return (
    <Panel title={s.timeUp ? "Time is up" : "Submitting your test"}>
      <div aria-live="polite" className="space-y-3">
        {s.link === "ok" ? <p>Sending your answers. This takes a few seconds.</p> : s.link === "signed_out" ? <SignedOut /> : <Notice bad>No connection. Your answers are kept on this device. Keep this page open, and they are sent as soon as the internet is back.</Notice>}
      </div>
    </Panel>
  );
}
const SignedOut = () => <Notice bad>You are signed out, so answers are kept only on this device. <a href="/login" target="_blank" className="font-medium underline">Sign in with your own details in a new tab</a>, then come back here.</Notice>;

function Status({ s }: { s: Snapshot }) {
  const text = s.link !== "ok" ? "Offline: kept on this device" : s.unsent ? "Saving…" : "All answers saved";
  return <span className={`text-sm ${s.link === "ok" ? "text-soft" : "font-medium text-bad"}`}>{text}</span>;
}

function Timer({ session }: { session: ExamSession }) {
  const [left, setLeft] = useState(() => session.remaining());
  useEffect(() => { const t = setInterval(() => setLeft(session.remaining()), 500); return () => clearInterval(t); }, [session]);
  const alert = left <= 60_000 ? "1 minute left" : left <= 300_000 ? "5 minutes left" : "";
  return <><span role="timer" aria-label="Time left" className={`rounded-md px-3 py-1 font-mono text-lg font-semibold tabular-nums ${left <= 300_000 ? "bg-bad-tint text-bad" : "bg-tint text-brand-dark"}`}>{clock(left)}</span><span className="sr-only" aria-live="assertive">{alert}</span></>;
}

function Palette({ s, go }: { s: Snapshot; go: (at: number) => void }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-2">
      {s.items.map(({ section: sec, q }, i) => {
        const a = s.answers[q.id];
        const state = [isAnswered(a) ? "answered" : a ? "not answered" : "not seen", a?.m && "marked for review"].filter(Boolean).join(", ");
        const heading = sec.id !== s.items[i - 1]?.section.id;
        return [
          heading && <h3 key={sec.id} className="col-span-full mt-2 text-sm font-medium first:mt-0">{sec.name}</h3>,
          <button key={q.id} type="button" onClick={() => go(i)} aria-label={`Question ${i + 1}, ${state}`} aria-current={i === s.at}
            className={`relative grid h-11 place-items-center rounded-full border-2 font-medium tabular-nums aria-[current=true]:ring-3 aria-[current=true]:ring-ink/60 ${isAnswered(a) ? "border-brand bg-brand text-white" : a ? "border-brand bg-white text-brand" : "border-line bg-white text-soft"}`}>
            {i + 1}{a?.m && <span aria-hidden="true" className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-[#8a5a00] text-xs font-bold text-white">?</span>}
          </button>,
        ];
      })}
    </div>
  );
}
const Key = () => (
  <ul className="mt-4 space-y-1 text-sm text-soft">
    <li><span className="mr-2 inline-block size-3 rounded-full bg-brand" />Answered</li><li><span className="mr-2 inline-block size-3 rounded-full border-2 border-brand" />Seen, not answered</li>
    <li><span className="mr-2 inline-block size-3 rounded-full border-2 border-line" />Not seen</li><li><span className="mr-2 inline-block size-3 rounded-full bg-[#8a5a00]" />Marked for review</li>
  </ul>
);

function Paper({ s, session, strict }: { s: Snapshot; session: ExamSession; strict: boolean }) {
  const list = useRef<HTMLDialogElement>(null);
  const finish = useRef<HTMLDialogElement>(null);
  const top = useRef<HTMLElement>(null);
  const { section, q } = s.items[s.at]!;
  const a = s.answers[q.id];
  const chosen = a?.r ?? [];
  const done = s.items.filter((i) => isAnswered(s.answers[i.q.id])).length;
  const review = s.items.filter((i) => s.answers[i.q.id]?.m).length;
  const sections = s.items.filter((x, i) => s.items[i - 1]?.section.id !== x.section.id);
  const choose = (id: string) => session.answer(q.type === "single" ? [id] : chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]);
  const go = (at: number) => { list.current?.close(); session.go(at); };
  useEffect(() => { top.current?.scrollTo(0, 0); }, [s.at]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || (e.target instanceof HTMLInputElement && e.target.type === "text")) return;
      // Arrow keys would change a focused option by default. Here they only move between questions.
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); session.go(session.get().at + (e.key === "ArrowRight" ? 1 : -1)); }
      const option = q.options["abcdef".indexOf(e.key.toLowerCase())];
      if (e.key.length === 1 && option) choose(option.id);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });

  const canFull = typeof document !== "undefined" && !!document.documentElement.requestFullscreen;
  return (
    <div className="flex h-dvh flex-col">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2">
          <div className="min-w-0"><h1 className="truncate text-base font-semibold">{s.title}</h1><Status s={s} /></div>
          <Timer session={session} />
        </div>
        {sections.length > 1 && <nav aria-label="Sections" className="mx-auto flex max-w-6xl gap-5 overflow-x-auto px-4">{sections.map((x) => <button key={x.section.id} type="button" aria-current={x.section.id === section.id} onClick={() => go(s.items.indexOf(x))} className="shrink-0 border-b-2 border-transparent py-2 text-soft aria-[current=true]:border-brand aria-[current=true]:font-medium aria-[current=true]:text-ink">{x.section.name}</button>)}</nav>}
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1">
        <main ref={top} className="min-w-0 flex-1 space-y-4 overflow-y-auto px-4 py-5" tabIndex={-1}>
          {s.link === "signed_out" && <SignedOut />}
          {s.link === "refused" && <Notice bad>The server did not accept the last save. Your answers are kept on this device. Tell your teacher now.</Notice>}
          {!s.onDevice && <Notice bad>This browser cannot keep answers on the device. Leave private browsing, or stay on this page while the internet is working.</Notice>}
          {strict && canFull && !document.fullscreenElement && <p className="flex flex-wrap items-center gap-3 text-sm text-soft">The test is not in full screen.<button type="button" className="link py-2" onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}>Return to full screen</button></p>}
          <div><h2>Question {s.at + 1} <span className="font-normal text-soft">of {s.items.length}</span></h2><p className="text-sm text-soft">{q.type === "single" ? "Choose one." : q.type === "multiple" ? "One or more may be correct." : "Type a number."} {rulesText(section)}</p></div>
          <div className="text-lg"><Content text={q.stem} /></div>
          {q.type === "numerical" ? (
            <div className="flex max-w-xs items-end gap-2">
              <label className="block flex-1"><span className="label">Your answer</span><input key={q.id} type="text" inputMode="decimal" autoComplete="off" className="input" value={chosen[0] ?? ""} maxLength={20} onChange={(e) => { const v = e.target.value.trim().replace("−", "-"); if (/^-?\d*\.?\d*$/.test(v)) session.answer(v ? [v] : []); }} /></label>
              {/* Phone number pads often have no minus key. */}
              <button type="button" className="btn-quiet" aria-label="Change between plus and minus" onClick={() => session.answer([chosen[0]?.startsWith("-") ? chosen[0].slice(1) : `-${chosen[0] ?? ""}`])}>±</button>
            </div>
          ) : (
            <fieldset key={q.id} className="space-y-3"><legend className="sr-only">Options</legend>
              {q.options.map((o, i) => {
                const on = chosen.includes(o.id);
                return (
                  <label key={o.id} className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-lg border-2 bg-white p-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${on ? "border-brand bg-tint" : "border-line"}`}>
                    <input type={q.type === "single" ? "radio" : "checkbox"} name={q.id} value={o.id} checked={on} onChange={() => choose(o.id)} className="sr-only" />
                    <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center border-2 border-brand font-semibold ${q.type === "single" ? "rounded-full" : "rounded-md"} ${on ? "bg-brand text-white" : "text-brand"}`}>{String.fromCharCode(65 + i)}</span>
                    <div className="min-w-0 pt-1"><Content text={o.text} /></div>
                  </label>
                );
              })}
            </fieldset>
          )}
          <div aria-live="polite">{s.error && <Notice bad>{s.error}</Notice>}</div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-quiet" aria-pressed={!!a?.m} onClick={() => session.mark()}>{a?.m ? "Remove review mark" : "Mark for review"}</button>
            {isAnswered(a) && <button type="button" className="btn-quiet" onClick={() => session.answer([])}>Clear answer</button>}
          </div>
        </main>
        <aside aria-label="All questions" className="hidden w-72 shrink-0 overflow-y-auto border-l border-line bg-white p-4 lg:block"><Palette s={s} go={go} /><Key /></aside>
      </div>

      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2">
          <button type="button" className="btn-quiet" disabled={s.at === 0} onClick={() => go(s.at - 1)}>Previous</button>
          <button type="button" className="btn-quiet lg:hidden" aria-label="All questions" onClick={() => list.current?.showModal()}>{done}/{s.items.length}</button>
          <button type="button" className="btn-quiet ml-auto" onClick={() => finish.current?.showModal()}>Submit</button>
          {s.at < s.items.length - 1 && <button type="button" className="btn" onClick={() => go(s.at + 1)}>Next</button>}
        </div>
      </footer>

      <dialog ref={list} aria-label="All questions" className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[80dvh] w-full max-w-none overflow-y-auto rounded-t-xl p-4 backdrop:bg-ink/50">
        <div className="mb-3 flex items-center justify-between"><h2>All questions</h2><button type="button" className="btn-quiet" onClick={() => list.current?.close()}>Close</button></div>
        <Palette s={s} go={go} /><Key />
      </dialog>
      <dialog ref={finish} aria-labelledby="finish" className="m-auto w-[min(28rem,calc(100%-2rem))] space-y-4 rounded-lg p-5 backdrop:bg-ink/50">
        <h2 id="finish">Submit your test?</h2>
        <p>{done} answered, {s.items.length - done} not answered{review ? `, ${review} marked for review` : ""}. You cannot change answers after this.</p>
        <div className="flex flex-wrap gap-3"><button type="button" className="btn" onClick={() => { finish.current?.close(); session.submit(); }}>Submit test</button><button type="button" className="btn-quiet" onClick={() => finish.current?.close()}>Keep working</button></div>
      </dialog>
    </div>
  );
}
