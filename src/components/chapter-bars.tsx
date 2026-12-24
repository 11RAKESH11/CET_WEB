type Row = { chapter: string; subject?: string; right: number; wrong: number; blank: number };

/** Share of questions answered correctly in each chapter, weakest first. The words carry everything the bar shows. */
export function ChapterBars({ rows }: { rows: Row[] }) {
  return (
    <ul className="space-y-4">
      {rows.map((c) => {
        const all = c.right + c.wrong + c.blank;
        const percent = all ? Math.round((c.right / all) * 100) : 0;
        return (
          <li key={`${c.subject}${c.chapter}`}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="font-medium">{c.chapter}</span><span className="text-sm text-soft"><strong className="text-ink">{percent}%</strong> correct: {c.right} right, {c.wrong} wrong, {c.blank} blank</span></p>
            <div aria-hidden="true" className="mt-1 h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-brand" style={{ width: `${percent}%` }} /></div>
          </li>
        );
      })}
    </ul>
  );
}
