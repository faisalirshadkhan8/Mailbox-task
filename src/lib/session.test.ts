import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { SESSION_TTL_SECONDS, sessionCookieOptions, signSession, verifySession } from "./session";

const secret = "a".repeat(32);
const alice = { id: "user-1", role: "CUSTOMER" } as const;

describe("session tokens", () => {
  it("round-trips the user id and role", async () => {
    const token = await signSession(alice, { secret });
    expect(await verifySession(token, secret)).toEqual(alice);
  });

  it("rejects a missing token", async () => {
    expect(await verifySession(undefined, secret)).toBeNull();
    expect(await verifySession("", secret)).toBeNull();
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signSession(alice, { secret: "b".repeat(32) });
    expect(await verifySession(token, secret)).toBeNull();
  });

  it("rejects a tampered token, e.g. a customer promoting itself to admin", async () => {
    const [header, , signature] = (await signSession(alice, { secret })).split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ sub: "user-1", role: "ADMIN" })).toString("base64url");
    expect(await verifySession(`${header}.${forgedPayload}.${signature}`, secret)).toBeNull();
  });

  it("expires after 8 hours", async () => {
    const nineHoursAgo = new Date(Date.now() - 9 * 60 * 60 * 1000);
    expect(await verifySession(await signSession(alice, { secret, now: nineHoursAgo }), secret)).toBeNull();

    const sevenHoursAgo = new Date(Date.now() - 7 * 60 * 60 * 1000);
    expect(await verifySession(await signSession(alice, { secret, now: sevenHoursAgo }), secret)).toEqual(alice);
  });

  it("rejects a validly signed token with an unknown role", async () => {
    const token = await new SignJWT({ role: "SUPERUSER" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(secret));
    expect(await verifySession(token, secret)).toBeNull();
  });

  it("uses an httpOnly, SameSite=Lax cookie that lives as long as the token", () => {
    expect(sessionCookieOptions()).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    expect(SESSION_TTL_SECONDS).toBe(28_800);
  });
});
