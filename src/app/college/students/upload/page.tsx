import type { Metadata } from "next";
import Link from "next/link";
import { getStructure } from "@/features/academics/service";
import { requireUser } from "@/lib/auth/session";
import { Upload } from "./upload";

export const metadata: Metadata = { title: "Upload students" };

export default async function UploadPage() {
  const { actor, tenantName, tenantCode } = await requireUser("college_admin");
  const { sections } = await getStructure(actor);
  return (
    <>
      <h1 className="no-print">Upload students from Excel</h1>
      {sections.length ? <Upload college={{ name: tenantName, code: tenantCode }} sections={sections.map((s) => `${s.className} | ${s.name}`)} /> : <p className="card">Students go into a section. <Link href="/college/classes" className="link">Add a class and section first.</Link></p>}
    </>
  );
}
