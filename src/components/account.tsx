import { eraseDetails, newPassword, switchAccount } from "@/app/college/actions";
import { ActionForm } from "./form";

export function AccountActions({ user, college }: { user: { id: string; status: string; loginId: string; role?: string }; college: { name: string; code: string } }) {
  const off = user.status === "disabled";
  if (user.loginId.startsWith("erased-")) return <p>This student&apos;s details were erased. Their marks stay in averages, without a name.</p>;
  return (
    <div className="flex flex-wrap items-start gap-3">
      <div><ActionForm action={newPassword} submit="Reset password" quiet college={college}><input type="hidden" name="userId" value={user.id} /></ActionForm></div>
      <div><ActionForm action={switchAccount} submit={off ? "Turn on account" : "Turn off account"} quiet>
        <input type="hidden" name="userId" value={user.id} /><input type="hidden" name="status" value={off ? "active" : "disabled"} />
      </ActionForm></div>
      {off && !user.role && <div><ActionForm action={eraseDetails} submit="Erase details" quiet confirm="Erase this student's name, roll number and consent record? This cannot be undone. Export their marks first if you need them."><input type="hidden" name="userId" value={user.id} /></ActionForm></div>}
    </div>
  );
}
