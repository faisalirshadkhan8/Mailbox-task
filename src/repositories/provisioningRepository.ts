import type { Mailbox as MailboxRow } from "@/generated/prisma/client";
import type { ProvisioningOutcome } from "@/domain/orderOutcome";
import type { Mailbox, MailboxStatus, Order } from "@/domain/types";
import { prisma } from "./db";
import { toOrder } from "./orderRepository";

export interface ClaimedOrder {
  order: Order;
  claimToken: string;
  mailboxes: Mailbox[];
}

export type MailboxResult =
  | { status: Extract<MailboxStatus, "ACTIVE">; providerRef: string }
  | { status: Extract<MailboxStatus, "FAILED">; error: string };

function toMailbox(row: MailboxRow): Mailbox {
  return {
    id: row.id,
    orderId: row.orderId,
    address: row.address,
    status: row.status,
    providerRef: row.providerRef,
    error: row.error,
  };
}

export async function claimNextPending(workerId: string, claimToken: string, leaseSeconds: number): Promise<ClaimedOrder | null> {
  return prisma.$transaction(async (tx) => {
    // Columns are TIMESTAMP without time zone holding UTC (Prisma's convention), so raw SQL never uses bare now().
    const claimed = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "Order"
      SET status = 'PROVISIONING',
          "claimToken" = ${claimToken},
          "leaseExpiresAt" = (now() AT TIME ZONE 'UTC') + ${leaseSeconds}::int * interval '1 second',
          attempts = attempts + 1,
          "updatedAt" = (now() AT TIME ZONE 'UTC')
      WHERE id = (
        SELECT id FROM "Order"
        WHERE status = 'PENDING'
        ORDER BY "createdAt"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id`;
    if (claimed.length === 0) return null;

    const id = claimed[0].id;
    await tx.auditLog.create({
      data: { orderId: id, fromStatus: "PENDING", toStatus: "PROVISIONING", actorType: "SYSTEM", actorId: workerId },
    });
    const row = await tx.order.findUniqueOrThrow({
      where: { id },
      include: { mailboxes: { orderBy: { address: "asc" } } },
    });
    return { order: toOrder(row), claimToken, mailboxes: row.mailboxes.map(toMailbox) };
  });
}

export async function recordMailboxResult(mailboxId: string, claimToken: string, result: MailboxResult): Promise<boolean> {
  const providerRef = result.status === "ACTIVE" ? result.providerRef : null;
  const error = result.status === "FAILED" ? result.error : null;
  // FOR SHARE: the reaper cannot fail the order between this token check and the mailbox write.
  const updated = await prisma.$executeRaw`
    UPDATE "Mailbox"
    SET status = ${result.status}::"MailboxStatus", "providerRef" = ${providerRef}, error = ${error}, "updatedAt" = (now() AT TIME ZONE 'UTC')
    WHERE id = ${mailboxId}
      AND EXISTS (
        SELECT 1 FROM "Order" o
        WHERE o.id = "Mailbox"."orderId" AND o.status = 'PROVISIONING' AND o."claimToken" = ${claimToken}
        FOR SHARE
      )`;
  return updated === 1;
}

export async function finishProvisioning(
  orderId: string,
  claimToken: string,
  workerId: string,
  outcome: ProvisioningOutcome,
  reason: string | null,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: "PROVISIONING", claimToken },
      data: { status: outcome, claimToken: null, leaseExpiresAt: null, lastError: reason },
    });
    if (count === 0) return false;
    await tx.auditLog.create({
      data: { orderId, fromStatus: "PROVISIONING", toStatus: outcome, actorType: "SYSTEM", actorId: workerId, reason },
    });
    return true;
  });
}

export async function failExpiredLeases(workerId: string, reason: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ orderId: string }[]>`
    WITH reaped AS (
      UPDATE "Order"
      SET status = 'FAILED', "claimToken" = NULL, "leaseExpiresAt" = NULL, "lastError" = ${reason}, "updatedAt" = (now() AT TIME ZONE 'UTC')
      WHERE status = 'PROVISIONING' AND "leaseExpiresAt" < (now() AT TIME ZONE 'UTC')
      RETURNING id
    )
    INSERT INTO "AuditLog" (id, "orderId", "fromStatus", "toStatus", "actorType", "actorId", reason, "createdAt")
    SELECT gen_random_uuid()::text, id, 'PROVISIONING'::"OrderStatus", 'FAILED'::"OrderStatus", 'SYSTEM'::"ActorType", ${workerId}, ${reason}, (now() AT TIME ZONE 'UTC')
    FROM reaped
    RETURNING "orderId"`;
  return rows.map((r) => r.orderId);
}
