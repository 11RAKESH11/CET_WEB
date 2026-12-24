import type { Metadata } from "next";
import { brand } from "@/lib/brand";
import { kept, notKept } from "@/lib/privacy";

export const metadata: Metadata = { title: "Privacy" };

export default function Privacy() {
  const contact = process.env.PRIVACY_EMAIL;
  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-10">
      <h1>Privacy</h1>
      <p>{brand} is used by schools and colleges to give tests. Your college decides who has an account and what it is used for. {brand} keeps the details for the college.</p>
      <h2>What is kept about a student</h2>
      <ul className="list-disc space-y-1 pl-5">{kept.map((k) => <li key={k}>{k}</li>)}</ul>
      <p>{notKept}</p>
      <h2>Who can see it</h2>
      <p>The student, and staff of the same college. Other colleges cannot. The people who run {brand} can see how many students a college has, but their screens do not show names or marks.</p>
      <h2>Cookies</h2>
      <p>One cookie keeps you signed in. During a test, your answers are also kept on your device until they reach the server. There is no tracking.</p>
      <h2>Your choices</h2>
      <p>Ask your college office to see, correct or erase your details, or to withdraw consent. Erased details can remain in backups for up to 5 weeks.</p>
      {contact && <p>To reach {brand} about privacy, write to <a className="link" href={`mailto:${contact}`}>{contact}</a>.</p>}
      <p><a className="link" href="/login">Sign in</a></p>
    </main>
  );
}
