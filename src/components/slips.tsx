"use client";

type Person = { name: string; loginId: string; password: string; group?: string };

/** Temporary passwords cannot be shown again, so the warning stays beside them. */
export function Slips({ people, college }: { people: Person[]; college?: { name: string; code?: string } }) {
  return (
    <section aria-label="Login slips" className="slips space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-md border border-brand bg-tint p-3">
        <p><strong>Print or copy {people.length === 1 ? "this login" : "these logins"} now.</strong> Passwords cannot be shown again.</p>
        <button type="button" className="btn" onClick={() => window.print()}>Print</button>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {people.map((p) => (
          <li key={p.loginId} className="slip rounded-md border border-dashed border-soft bg-white p-3 text-sm">
            <p className="font-semibold">{p.name}{p.group && <span className="font-normal text-soft">, {p.group}</span>}</p>
            {college && <p className="text-soft">{college.name}</p>}
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {college?.code && <><dt>College code</dt><dd className="font-mono">{college.code}</dd></>}
              <dt>Login ID</dt><dd className="font-mono">{p.loginId}</dd>
              <dt>Password</dt><dd className="font-mono" data-testid="temp-password">{p.password}</dd>
            </dl>
            <p className="mt-2 text-soft">You will choose your own password at first login.</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
