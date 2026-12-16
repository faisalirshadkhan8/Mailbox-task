export const ORDER_STATUSES = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const MAILBOX_STATUSES = ["PENDING", "ACTIVE", "FAILED"] as const;
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number];

export const ACTOR_TYPES = ["CUSTOMER", "ADMIN", "SYSTEM"] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const PROVIDERS = ["GOOGLE", "MICROSOFT"] as const;
export type ProviderName = (typeof PROVIDERS)[number];
