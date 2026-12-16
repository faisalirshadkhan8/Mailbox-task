import { Prisma, type Order as OrderRow } from "@/generated/prisma/client";
import type { ActorType, Order, ProviderName } from "@/domain/types";
import { prisma } from "./db";

export interface NewOrder {
  id: string;
  customerId: string;
  domain: string;
  provider: ProviderName;
  idempotencyKey: string;
  requestHash: string;
  mailboxAddresses: string[];
  createdBy: { actorType: ActorType; actorId: string };
}

export type InsertOrderResult = { kind: "created"; order: Order } | { kind: "duplicate_key" };

export function toOrder(row: OrderRow): Order {
  return {
    id: row.id,
    customerId: row.customerId,
    domain: row.domain,
    provider: row.provider,
    mailboxCount: row.mailboxCount,
    status: row.status,
    attempts: row.attempts,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function insertOrderWithMailboxes(o: NewOrder): Promise<InsertOrderResult> {
  try {
    const row = await prisma.order.create({
      data: {
        id: o.id,
        customerId: o.customerId,
        domain: o.domain,
        provider: o.provider,
        mailboxCount: o.mailboxAddresses.length,
        idempotencyKey: o.idempotencyKey,
        requestHash: o.requestHash,
        mailboxes: { createMany: { data: o.mailboxAddresses.map((address) => ({ address })) } },
        auditLogs: {
          create: { fromStatus: null, toStatus: "PENDING", actorType: o.createdBy.actorType, actorId: o.createdBy.actorId },
        },
      },
    });
    return { kind: "created", order: toOrder(row) };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { kind: "duplicate_key" };
    }
    throw err;
  }
}

export async function findOrderByIdempotencyKey(
  customerId: string,
  idempotencyKey: string,
): Promise<{ order: Order; requestHash: string } | null> {
  const row = await prisma.order.findUnique({
    where: { customerId_idempotencyKey: { customerId, idempotencyKey } },
  });
  return row ? { order: toOrder(row), requestHash: row.requestHash } : null;
}
