import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppError } from "@/domain/errors";
import type { Role } from "@/domain/types";
import { SESSION_COOKIE, sessionCookieOptions, signSession, verifySession } from "@/lib/session";
import { findSessionUser, type SessionUser } from "@/services/authService";

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  return session ? findSessionUser(session.id) : null;
}

export async function requireApiUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("UNAUTHENTICATED", "Sign in to continue");
  return user;
}

export async function requirePageUser(role?: Role): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (role && user.role !== role) redirect("/");
  return user;
}

export async function startSession(user: SessionUser): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, await signSession(user), sessionCookieOptions());
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
