import { Nav } from "./nav";

/** Four answer bubbles with one filled in. */
export function Mark() {
  return (
    <svg width="44" height="12" viewBox="0 0 44 12" aria-hidden="true" className="text-brand">
      {[6, 17, 28, 39].map((x, i) => (
        <circle key={x} cx={x} cy="6" r="4" fill={i === 1 ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" />
      ))}
    </svg>
  );
}

export function Shell(props: { title: string; person: string; role: string; links: { href: string; label: string }[]; signOut: () => Promise<void>; passwordLink?: boolean; children: React.ReactNode }) {
  return (
    <>
      <header className="no-print border-b border-line bg-white">
        <div className="mx-auto max-w-5xl px-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-3 pb-1">
            <p className="flex items-center gap-3 font-semibold"><Mark />{props.title}</p>
            <div className="flex flex-wrap items-center gap-x-4 text-sm">
              <span>{props.person} <span className="text-soft">({props.role})</span></span>
              {props.passwordLink && <a href="/change-password" className="link py-2">Change password</a>}
              <form action={props.signOut}><button className="link py-2">Sign out</button></form>
            </div>
          </div>
          <Nav links={props.links} />
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:py-8">{props.children}</main>
    </>
  );
}

export function EntryPage({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div className="space-y-3"><Mark /><h1>{title}</h1>{intro && <p className="text-soft">{intro}</p>}</div>
      <div>{children}</div>
    </main>
  );
}
