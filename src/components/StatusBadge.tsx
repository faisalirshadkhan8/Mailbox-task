import type { MailboxStatus, OrderStatus } from "@/domain/types";

const STYLES: Record<OrderStatus | MailboxStatus, string> = {
  PENDING: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  PROVISIONING: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  ACTIVE: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  FAILED: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

export function StatusBadge({ status }: { status: OrderStatus | MailboxStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STYLES[status]}`}>{status}</span>
  );
}
