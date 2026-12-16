import { AppError } from "@/domain/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import { findUserByEmail, findUserById, type UserSummary } from "@/repositories/userRepository";

export type SessionUser = UserSummary;

let dummyHash: Promise<string> | undefined;

export async function authenticate(email: string, password: string): Promise<SessionUser> {
  const user = await findUserByEmail(email.trim().toLowerCase());
  // Unknown emails still pay for a hash check, so response time does not reveal which emails exist.
  dummyHash ??= hashPassword("timing-equaliser");
  const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
  if (!user || !valid) throw new AppError("UNAUTHENTICATED", "Invalid email or password");
  return { id: user.id, email: user.email, role: user.role };
}

export async function findSessionUser(userId: string): Promise<SessionUser | null> {
  return findUserById(userId);
}
