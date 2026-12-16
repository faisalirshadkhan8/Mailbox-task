import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { ROLES, type Actor } from "@/domain/types";
import { readSessionSecret } from "./env";

export const SESSION_COOKIE = "session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

const payloadSchema = z.object({ sub: z.string().min(1), role: z.enum(ROLES) });

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signSession(
  actor: Actor,
  options: { secret?: string; now?: Date } = {},
): Promise<string> {
  const issuedAt = Math.floor((options.now ?? new Date()).getTime() / 1000);
  return new SignJWT({ role: actor.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(actor.id)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + SESSION_TTL_SECONDS)
    .sign(key(options.secret ?? readSessionSecret()));
}

export async function verifySession(token: string | undefined, secret: string = readSessionSecret()): Promise<Actor | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"] });
    const parsed = payloadSchema.safeParse(payload);
    return parsed.success ? { id: parsed.data.sub, role: parsed.data.role } : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
