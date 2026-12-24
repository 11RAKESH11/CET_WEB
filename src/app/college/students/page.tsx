import type { Metadata } from "next";
import Link from "next/link";
import { AccountActions } from "@/components/account";
import { ActionForm, Field, Select } from "@/components/form";
import { getStructure } from "@/features/academics/service";
import { listStudents, PAGE_SIZE } from "@/features/people/service";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { moveToSection, saveStudent } from "../actions";

export const metadata: Metadata = { title: "Students" };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Students({ searchParams }: { searchParams: Search }) {
  const { actor, tenantName, tenantCode } = await requireUser("college_admin");
  const query = await searchParams;
  const one = (k: string) => (typeof query[k] === "string" ? query[k] : "");
  const search = one("q").slice(0, 100);
  const sectionId = isId(one("section")) ? one("section") : undefined;
  const page = Math.min(Math.max(Math.trunc(Number(one("page"))) || 1, 1), 10000);
  const [{ sections }, { rows, total }] = await Promise.all([getStructure(actor), listStudents(actor, { search, sectionId, page })]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const options = sections.map((s) => <option key={s.id} value={s.id}>{s.className} {s.name}</option>);
  const pageLink = (n: number) => `/college/students?${new URLSearchParams({ q: search, section: sectionId ?? "", page: String(n) })}`;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Students</h1>
        <Link href="/college/students/upload" className="btn">Upload from Excel</Link>
      </div>
      {!sections.length && <p className="card">Students go into a section. <Link href="/college/classes" className="link">Add a class and section first.</Link></p>}
      {sections.length > 0 && (
        <details className="card">
          <summary className="font-medium">Add one student</summary>
          <div className="mt-4 max-w-md">
            <ActionForm action={saveStudent} submit="Add student" college={{ name: tenantName, code: tenantCode }}>
              <Field label="Full name" name="name" maxLength={100} />
              <Field label="Roll number" name="loginId" autoCapitalize="none" maxLength={30} />
              <Select label="Section" name="sectionId" defaultValue=""><option value="" disabled>Choose a section</option>{options}</Select>
            </ActionForm>
          </div>
        </details>
      )}
      <form className="flex flex-wrap items-end gap-3" role="search">
        <label className="grow sm:max-w-xs"><span className="label">Name or roll number</span><input className="input" type="search" name="q" defaultValue={search} /></label>
        <label><span className="label">Section</span><select className="input" name="section" defaultValue={sectionId ?? ""}><option value="">All sections</option>{options}</select></label>
        <button className="btn-quiet">Search</button>
      </form>
      <p className="text-soft">{total === 1 ? "1 student" : `${total} students`}</p>
      {rows.length > 0 && (
        <ul className="card divide-y divide-line py-1!">
          {rows.map((s) => (
            <li key={s.id}>
              <details className="py-3">
                <summary>
                  <span className="font-medium">{s.name}</span> <span className="text-soft">{s.loginId}, {s.className ? `${s.className} ${s.sectionName}` : "not in a section this year"}</span>
                  {s.status === "disabled" && <span className="tag-bad ml-2">Turned off</span>}
                </summary>
                <div className="mt-3 space-y-4 pl-4">
                  {sections.length > 0 && (
                    <div><ActionForm action={moveToSection} submit="Change section" quiet className="flex flex-wrap items-end gap-3">
                      <input type="hidden" name="userId" value={s.id} />
                      <Select key={s.sectionId} label="Section" name="sectionId" defaultValue={s.sectionId ?? ""}><option value="" disabled>Choose a section</option>{options}</Select>
                    </ActionForm></div>
                  )}
                  <AccountActions user={s} college={{ name: tenantName, code: tenantCode }} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4">
          {page > 1 && <Link className="link" href={pageLink(page - 1)}>Previous</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link className="link" href={pageLink(page + 1)}>Next</Link>}
        </nav>
      )}
    </>
  );
}
