"use client";

export function TickAll() {
  return (
    <label className="flex min-h-11 items-center gap-3 font-medium">
      <input type="checkbox" className="size-5 accent-brand" onChange={(e) => e.target.form?.querySelectorAll<HTMLInputElement>('input[name="student"]').forEach((box) => { box.checked = e.target.checked; })} />
      Tick everyone
    </label>
  );
}
