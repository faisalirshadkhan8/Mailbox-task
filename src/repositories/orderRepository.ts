import { Prisma, type Order as OrderRow } from "@/generated/prisma/client";
import type { ActorType, Order, OrderDetail, OrderStatus, OrderSummary, ProviderName } from "@/domain/types";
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

export interface OrderFilters {
  status?: OrderStatus;
  provider?: ProviderName;
  customerId?: string;
}

export async function findOrderById(id: string): Promise<Order | null> {
  const row = await prisma.order.findUnique({ where: { id } });
  return row ? toOrder(row) : null;
}

export async function listOrders(
  filters: OrderFilters,
  page: { skip: number; take: number },
): Promise<{ items: OrderSummary[]; total: number }> {
  const where = { status: filters.status, provider: filters.provider, customerId: filters.customerId };
  const [rows, total] = await prisma.$transaction([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: page.skip,
      take: page.take,
      include: { customer: { select: { email: true } } },
    }),
    prisma.order.count({ where }),
  ]);
  return { items: rows.map((r) => ({ ...toOrder(r), customerEmail: r.customer.email })), total };
}

export async function findOrderDetail(id: string): Promise<OrderDetail | null> {
  const row = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: { select: { email: true } },
      mailboxes: { orderBy: { address: "asc" } },
      auditLogs: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!row) return null;

  const userIds = [...new Set(row.auditLogs.filter((a) => a.actorType !== "SYSTEM" && a.actorId).map((a) => a.actorId!))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } })
    : [];
  const emailById = new Map(users.map((u) => [u.id, u.email]));

  return {
    ...toOrder(row),
    customerEmail: row.customer.email,
    mailboxes: row.mailboxes.map((m) => ({
      id: m.id,
      orderId: m.orderId,
      address: m.address,
      status: m.status,
      providerRef: m.providerRef,
      error: m.error,
    })),
    auditLog: row.auditLogs.map((a) => ({
      id: a.id,
      fromStatus: a.fromStatus,
      toStatus: a.toStatus,
      actorType: a.actorType,
      actorId: a.actorId,
      actorLabel: a.actorType === "SYSTEM" ? a.actorId : (emailById.get(a.actorId ?? "") ?? a.actorId),
      reason: a.reason,
      createdAt: a.createdAt,
    })),
  };
}

export async function resetFailedOrder(id: string, adminId: string): Promise<Order | null> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id, status: "FAILED" },
      data: { status: "PENDING", lastError: null },
    });
    if (count === 0) return null;
    await tx.mailbox.updateMany({ where: { orderId: id, status: "FAILED" }, data: { status: "PENDING", error: null } });
    await tx.auditLog.create({
      data: { orderId: id, fromStatus: "FAILED", toStatus: "PENDING", actorType: "ADMIN", actorId: adminId },
    });
    return toOrder(await tx.order.findUniqueOrThrow({ where: { id } }));
  });
}
