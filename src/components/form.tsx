"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import type { ActionState } from "@/lib/action";
import { Slips } from "./slips";

type Props = {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  submit: string;
  quiet?: boolean;
  className?: string;
  /** Asked before sending. Use it only when the action cannot be undone. */
  confirm?: string;
  children?: React.ReactNode;
  college?: { name: string; code?: string };
};

export function ActionForm({ action, submit, quiet, className = "space-y-4", confirm, children, college }: Props) {
  const [state, run, pending] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) form.current?.reset();
  }, [state]);
  return (
    <div>
      <form
        ref={form}
        action={run}
        className={className}
        onSubmit={(e) => {
          // React clears a form after every action. Keep what was typed when there is an error.
          e.preventDefault();
          if (confirm && !window.confirm(confirm)) return;
          const data = new FormData(e.currentTarget);
          startTransition(() => run(data));
        }}
      >
        {children}
        <button className={quiet ? "btn-quiet" : "btn"} disabled={pending}>{pending ? "Please wait…" : submit}</button>
      </form>
      <div aria-live="polite">
        {state.error && <p className="mt-3 rounded-md bg-bad-tint px-3 py-2 text-bad">{state.error}</p>}
        {state.ok && <p className="mt-3 rounded-md bg-tint px-3 py-2 text-brand-dark">{state.ok}</p>}
      </div>
      {state.credentials && <div className="mt-4"><Slips college={college} people={state.credentials} /></div>}
    </div>
  );
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input" required maxLength={128} {...input} />
      {hint && <span className="mt-1 block text-sm text-soft">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...select }: { label: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select className="input" required {...select}>{children}</select>
    </label>
  );
}
