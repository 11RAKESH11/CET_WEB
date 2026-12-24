import type { Metadata } from "next";
import { getSystem } from "@/features/system/service";
import { requirePlatform } from "@/lib/auth/session";

export const metadata: Metadata = { title: "System" };
const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export default async function System() {
  await requirePlatform();
  const s = await getSystem();
  return (
    <>
      <h1>System</h1>
      <dl className="card grid gap-4 sm:grid-cols-3">
        <div><dt className="text-soft">Backups</dt><dd className={s.backup.ok ? "font-semibold" : "font-semibold text-bad"}>{s.backup.text}</dd></div>
        <div><dt className="text-soft">Last backup</dt><dd className="font-semibold">{s.lastBackupAt ? time.format(s.lastBackupAt) : "None yet"}</dd></div>
        <div><dt className="text-soft">Database size</dt><dd className="font-semibold">{s.bytes < 1e9 ? `${Math.ceil(s.bytes / 1e6)} MB` : `${(s.bytes / 1e9).toFixed(1)} GB`}</dd></div>
      </dl>
      <h2>Errors in the last 30 days</h2>
      {!s.errors.length && <p className="card">No errors. If a page fails for someone, it is listed here.</p>}
      {s.errors.length > 0 && (
        <ul className="card divide-y divide-line py-1!">
          {s.errors.map((e) => (
            <li key={e.fingerprint} className="space-y-1 py-3">
              <p><span className="font-mono text-sm">{e.route}</span> <span className="text-soft">{e.total === 1 ? "once" : `${e.total} times`}, last {time.format(e.lastAt)}</span></p>
              <p className="text-sm wrap-anywhere">{e.message}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
