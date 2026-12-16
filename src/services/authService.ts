import { AppError } from "@/domain/errors";
import type { Actor } from "@/domain/types";
import { findUserByEmail } from "@/repositories/userRepository";

// TODO(auth): phase 5 replaces this stub with the signed-in user from the session cookie.
export async function resolveActor(): Promise<Actor> {
  const user = await findUserByEmail("alice@example.com");
  if (!user) throw new AppError("UNAUTHENTICATED", "Seeded user not found; run npm run db:seed");
  return { id: user.id, role: user.role };
}
