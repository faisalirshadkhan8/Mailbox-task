import type { Actor } from "@/domain/types";
import { prisma } from "@/repositories/db";
import { assertTestDatabase } from "./testDatabase";

export async function resetDatabase(): Promise<void> {
  assertTestDatabase(process.env.DATABASE_URL);
  await prisma.$executeRawUnsafe('TRUNCATE "AuditLog", "Mailbox", "Order", "User" CASCADE');
}

export async function createCustomer(email: string): Promise<Actor> {
  const user = await prisma.user.create({ data: { email, passwordHash: "not-used", role: "CUSTOMER" } });
  return { id: user.id, role: "CUSTOMER" };
}

export async function countRows() {
  const [orders, mailboxes, auditLogs] = await Promise.all([
    prisma.order.count(),
    prisma.mailbox.count(),
    prisma.auditLog.count(),
  ]);
  return { orders, mailboxes, auditLogs };
}

export { prisma };
