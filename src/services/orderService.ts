import { randomUUID } from "node:crypto";
import { AppError } from "@/domain/errors";
import { mailboxAddresses } from "@/domain/mailboxAddresses";
import { canonicalOrderRequest, requestHash, type OrderRequest } from "@/domain/orderRequest";
import { assertTransition } from "@/domain/orderStateMachine";
import type { Actor, Order } from "@/domain/types";
import { findOrderByIdempotencyKey, insertOrderWithMailboxes } from "@/repositories/orderRepository";

export interface CreateOrderResult {
  order: Order;
  replayed: boolean;
}

export async function createOrder(actor: Actor, input: OrderRequest, idempotencyKey: string): Promise<CreateOrderResult> {
  if (actor.role !== "CUSTOMER") throw new AppError("FORBIDDEN", "Only customers can create orders");
  assertTransition(null, "PENDING", actor.role);

  const request = canonicalOrderRequest(input);
  const hash = requestHash(request);
  const id = randomUUID();

  const result = await insertOrderWithMailboxes({
    id,
    customerId: actor.id,
    domain: request.domain,
    provider: request.provider,
    idempotencyKey,
    requestHash: hash,
    mailboxAddresses: mailboxAddresses(id, request.domain, request.mailboxCount),
    createdBy: { actorType: "CUSTOMER", actorId: actor.id },
  });
  if (result.kind === "created") return { order: result.order, replayed: false };

  const existing = await findOrderByIdempotencyKey(actor.id, idempotencyKey);
  if (!existing) {
    throw new AppError("CONFLICT", "Another request with this Idempotency-Key is in progress; retry");
  }
  if (existing.requestHash !== hash) {
    throw new AppError("IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different order", {
      orderId: existing.order.id,
    });
  }
  return { order: existing.order, replayed: true };
}
