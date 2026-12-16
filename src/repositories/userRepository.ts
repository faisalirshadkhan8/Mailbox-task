import type { Role } from "@/domain/types";
import { prisma } from "./db";

export interface UserRecord {
  id: string;
  email: string;
  role: Role;
  passwordHash: string;
}

export interface UserSummary {
  id: string;
  email: string;
  role: Role;
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, passwordHash: true },
  });
}

export async function findUserById(id: string): Promise<UserSummary | null> {
  return prisma.user.findUnique({ where: { id }, select: { id: true, email: true, role: true } });
}
