import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { homePath, type Role } from "./actor";
import { readPlatformStep, readSession, SESSION_HOURS } from "./service";

const USER_COOKIE = "session";
const PLATFORM_COOKIE = "platform_session";
const options = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_HOURS * 3600 } as const;

export const userCookie = async () => (await cookies()).get(USER_COOKIE)?.value;
export const setUserCookie = async (value: string) => void (await cookies()).set(USER_COOKIE, value, options);
export const clearUserCookie = async () => void (await cookies()).delete(USER_COOKIE);
export const platformCookie = async () => (await cookies()).get(PLATFORM_COOKIE)?.value;
export const setPlatformCookie = async (value: string) => void (await cookies()).set(PLATFORM_COOKIE, value, options);
export const clearPlatformCookie = async () => void (await cookies()).delete(PLATFORM_COOKIE);

export const currentSession = cache(async () => readSession(await userCookie()));

/** Every college page and action calls this itself; a layout check alone is not enough. */
export async function requireUser(...roles: Role[]) {
  const session = await currentSession();
  if (!session) redirect("/login");
  if (session.mustChangePassword) redirect("/change-password");
  if (roles.length && !roles.includes(session.actor.role)) redirect(homePath[session.actor.role]);
  return session;
}

export const currentPlatformStep = cache(async () => readPlatformStep(await platformCookie()));
export const currentPlatform = async () => (await currentPlatformStep())?.actor;
export async function requirePlatform() {
  const step = await currentPlatformStep();
  if (!step) redirect("/platform/login");
  if (!step.actor) redirect("/platform/two-step");
  return step.actor;
}
