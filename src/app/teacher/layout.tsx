import { UserShell } from "@/components/user-shell";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <UserShell roles={["teacher"]}>{children}</UserShell>;
}
