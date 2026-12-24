/** Everyone is in India, so times on screen and in forms are Indian Standard Time. */
const zone = "Asia/Kolkata";
const shown = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: zone });
export const showTime = (d: Date) => shown.format(d);

export function readTime(value: string): Date | undefined {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return;
  const d = new Date(`${value}:00+05:30`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
export const inputTime = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 16);
