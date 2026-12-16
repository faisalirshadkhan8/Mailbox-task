export const ORDER_STATUSES = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const MAILBOX_STATUSES = ["PENDING", "ACTIVE", "FAILED"] as const;
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number];

export const ACTOR_TYPES = ["CUSTOMER", "ADMIN", "SYSTEM"] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const PROVIDERS = ["GOOGLE", "MICROSOFT"] as const;
export type ProviderName = (typeof PROVIDERS)[number];

export const ROLES = ["CUSTOMER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export interface Actor {
  id: string;
  role: Role;
}

export interface Order {
  id: string;
  customerId: string;
  domain: string;
  provider: ProviderName;
  mailboxCount: number;
  status: OrderStatus;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Mailbox {
  id: string;
  orderId: string;
  address: string;
  status: MailboxStatus;
  providerRef: string | null;
  error: string | null;
}

export interface AuditEntry {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorType: ActorType;
  actorId: string | null;
  actorLabel: string | null;
  reason: string | null;
  createdAt: Date;
}

export interface OrderSummary extends Order {
  customerEmail: string;
}

export interface OrderDetail extends OrderSummary {
  mailboxes: Mailbox[];
  auditLog: AuditEntry[];
}
