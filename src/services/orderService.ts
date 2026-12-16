import { randomUUID } from "node:crypto";
import { AppError } from "@/domain/errors";
import { mailboxAddresses } from "@/domain/mailboxAddresses";
import { canonicalOrderRequest, requestHash, type OrderRequest } from "@/domain/orderRequest";
import { assertTransition } from "@/domain/orderStateMachine";
import { canCreateOrder, canRetryOrder, canViewAllOrders, canViewOrder } from "@/domain/policies";
import type { Actor, Order, OrderDetail, OrderStatus, OrderSummary, ProviderName } from "@/domain/types";
import {
  findOrderById,
  findOrderByIdempotencyKey,
  findOrderDetail,
  insertOrderWithMailboxes,
  listOrders as listOrderRows,
  resetFailedOrder,
} from "@/repositories/orderRepository";

export interface CreateOrderResult {
  order: Order;
  replayed: boolean;
}

export async function createOrder(actor: Actor, input: OrderRequest, idempotencyKey: string): Promise<CreateOrderResult> {
  if (!canCreateOrder(actor)) throw new AppError("FORBIDDEN", "Only customers can create orders");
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

export const ORDERS_PAGE_SIZE = 20;

export interface OrderListParams {
  status?: OrderStatus;
  provider?: ProviderName;
  page: number;
}

export interface OrderPage {
  items: OrderSummary[];
  total: number;
  page: number;
  pageCount: number;
}

export async function listOrders(actor: Actor, params: OrderListParams): Promise<OrderPage> {
  const customerId = canViewAllOrders(actor) ? undefined : actor.id;
  const page = Math.max(1, Math.floor(params.page));
  const { items, total } = await listOrderRows(
    { status: params.status, provider: params.provider, customerId },
    { skip: (page - 1) * ORDERS_PAGE_SIZE, take: ORDERS_PAGE_SIZE },
  );
  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE)) };
}

export async function getOrderDetail(actor: Actor, orderId: string): Promise<OrderDetail> {
  const order = await findOrderDetail(orderId);
  if (!order || !canViewOrder(actor, order)) throw new AppError("NOT_FOUND", "Order not found");
  return order;
}

export async function retryOrder(actor: Actor, orderId: string): Promise<Order> {
  if (!canRetryOrder(actor)) throw new AppError("FORBIDDEN", "Only admins can retry orders");
  const current = await findOrderById(orderId);
  if (!current) throw new AppError("NOT_FOUND", "Order not found");
  assertTransition(current.status, "PENDING", actor.role);

  const retried = await resetFailedOrder(orderId, actor.id);
  if (!retried) throw new AppError("CONFLICT", "The order changed while retrying; refresh and try again");
  return retried;
}
