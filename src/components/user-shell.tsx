import { signOut } from "@/app/login/actions";
import { roleName, type Role } from "@/lib/auth/actor";
import { requireUser } from "@/lib/auth/session";
import { Shell } from "./shell";

const work = [{ href: "/questions", label: "Questions" }, { href: "/tests", label: "Tests" }];
const links: Record<Role, { href: string; label: string }[]> = {
  college_admin: [
    { href: "/college", label: "Overview" }, { href: "/college/classes", label: "Classes" }, { href: "/college/students", label: "Students" },
    { href: "/college/consent", label: "Consent" }, { href: "/college/staff", label: "Staff" }, ...work, { href: "/college/reports", label: "Reports" }, { href: "/college/activity", label: "Activity" },
  ],
  teacher: [{ href: "/teacher", label: "My sections" }, ...work],
  student: [{ href: "/student", label: "Home" }, { href: "/student/progress", label: "Progress" }],
};

export async function UserShell({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { actor, tenantName } = await requireUser(...roles);
  return <Shell title={tenantName} person={actor.name} role={roleName[actor.role]} signOut={signOut} passwordLink links={links[actor.role]}>{children}</Shell>;
}
