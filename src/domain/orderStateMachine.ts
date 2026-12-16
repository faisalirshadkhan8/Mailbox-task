import { AppError } from "./errors";
import type { ActorType, OrderStatus } from "./types";

export type FromStatus = OrderStatus | null;

export interface Transition {
  from: FromStatus;
  to: OrderStatus;
  actors: readonly ActorType[];
  trigger: string;
}

export const TRANSITIONS: readonly Transition[] = [
  { from: null, to: "PENDING", actors: ["CUSTOMER"], trigger: "customer creates the order" },
  { from: "PENDING", to: "PROVISIONING", actors: ["SYSTEM"], trigger: "worker claims the order" },
  { from: "PROVISIONING", to: "ACTIVE", actors: ["SYSTEM"], trigger: "every mailbox is ACTIVE" },
  { from: "PROVISIONING", to: "FAILED", actors: ["SYSTEM"], trigger: "a mailbox failed, or the lease expired" },
  { from: "FAILED", to: "PENDING", actors: ["ADMIN"], trigger: "admin retries the order" },
];

export type RejectionReason = "NO_SUCH_TRANSITION" | "ACTOR_NOT_ALLOWED";

export interface InvalidTransitionDetails {
  from: FromStatus;
  to: OrderStatus;
  actor: ActorType;
  reason: RejectionReason;
}

function findTransition(from: FromStatus, to: OrderStatus): Transition | undefined {
  return TRANSITIONS.find((t) => t.from === from && t.to === to);
}

export function canTransition(from: FromStatus, to: OrderStatus, actor: ActorType): boolean {
  return findTransition(from, to)?.actors.includes(actor) ?? false;
}

export function assertTransition(from: FromStatus, to: OrderStatus, actor: ActorType): void {
  const transition = findTransition(from, to);
  if (transition?.actors.includes(actor)) return;

  const details: InvalidTransitionDetails = {
    from,
    to,
    actor,
    reason: transition ? "ACTOR_NOT_ALLOWED" : "NO_SUCH_TRANSITION",
  };
  const fromLabel = from ?? "(new order)";
  const message = transition
    ? `${actor} cannot move an order from ${fromLabel} to ${to}`
    : `Cannot move an order from ${fromLabel} to ${to}`;
  throw new AppError("INVALID_TRANSITION", message, details);
}
