import { Shell } from "@/components/shell";
import { requirePlatform } from "@/lib/auth/session";
import { brand } from "@/lib/brand";
import { platformSignOut } from "../actions";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePlatform();
  return (
    <Shell title={brand} person={actor.name} role="Platform admin" signOut={platformSignOut} links={[{ href: "/platform", label: "Colleges" }, { href: "/platform/questions", label: "Shared questions" }, { href: "/platform/syllabus", label: "Syllabus" }, { href: "/platform/patterns", label: "Exam patterns" }, { href: "/platform/activity", label: "Activity" }, { href: "/platform/system", label: "System" }]}>
      {children}
    </Shell>
  );
}
