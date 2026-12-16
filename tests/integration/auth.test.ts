import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/domain/errors";
import { hashPassword } from "@/lib/password";
import { authenticate, findSessionUser } from "@/services/authService";
import { prisma, resetDatabase } from "./fixtures";

let adminId: string;

beforeEach(async () => {
  await resetDatabase();
  const admin = await prisma.user.create({
    data: { email: "admin@test.local", passwordHash: await hashPassword("correct-horse"), role: "ADMIN" },
  });
  adminId = admin.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function loginError(email: string, password: string): Promise<AppError> {
  const err = await authenticate(email, password).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

describe("authenticate against real Postgres", () => {
  it("returns the user, with role from the database, for the right password", async () => {
    expect(await authenticate("admin@test.local", "correct-horse")).toEqual({
      id: adminId,
      email: "admin@test.local",
      role: "ADMIN",
    });
  });

  it("ignores case and surrounding spaces in the email", async () => {
    expect((await authenticate("  Admin@Test.Local ", "correct-horse")).id).toBe(adminId);
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    const wrongPassword = await loginError("admin@test.local", "wrong");
    const unknownEmail = await loginError("nobody@test.local", "correct-horse");

    expect(wrongPassword.code).toBe("UNAUTHENTICATED");
    expect(unknownEmail.code).toBe("UNAUTHENTICATED");
    expect(unknownEmail.message).toBe(wrongPassword.message);
  });

  it("finds the session user by id, and nothing once the user is gone", async () => {
    expect(await findSessionUser(adminId)).toEqual({ id: adminId, email: "admin@test.local", role: "ADMIN" });
    await prisma.user.delete({ where: { id: adminId } });
    expect(await findSessionUser(adminId)).toBeNull();
  });
});
