import type { Actor, Order } from "./types";

export function canViewOrder(actor: Actor, order: Pick<Order, "customerId">): boolean {
  return actor.role === "ADMIN" || order.customerId === actor.id;
}

export function canViewAllOrders(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

export function canRetryOrder(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

export function canCreateOrder(actor: Actor): boolean {
  return actor.role === "CUSTOMER";
}
