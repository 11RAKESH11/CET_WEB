"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-md space-y-3 px-4 py-20">
      <h1>This page did not load</h1>
      <p>Something went wrong on our side. Try again. If it keeps happening, tell your college office.</p>
      <button className="btn" onClick={reset}>Try again</button>
    </main>
  );
}
