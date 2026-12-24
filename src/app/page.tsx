import { redirect } from "next/navigation";
import { homePath } from "@/lib/auth/actor";
import { requireUser } from "@/lib/auth/session";

export default async function Home() {
  const { actor } = await requireUser();
  redirect(homePath[actor.role]);
}
