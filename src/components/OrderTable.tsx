import Link from "next/link";
import type { OrderSummary } from "@/domain/types";
import { formatDateTime, shortId } from "@/lib/format";
import { RetryButton } from "./RetryButton";
import { StatusBadge } from "./StatusBadge";

export function OrderTable({
  orders,
  showCustomer = false,
  showRetry = false,
}: {
  orders: OrderSummary[];
  showCustomer?: boolean;
  showRetry?: boolean;
}) {
  if (orders.length === 0) {
    return <p className="rounded-md border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">No orders found.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-md border border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            <th className="px-3 py-2">Order</th>
            <th className="px-3 py-2">Created</th>
            {showCustomer && <th className="px-3 py-2">Customer</th>}
            <th className="px-3 py-2">Domain</th>
            <th className="px-3 py-2">Provider</th>
            <th className="px-3 py-2 text-right">Mailboxes</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Last error</th>
            {showRetry && <th className="px-3 py-2" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {orders.map((o) => (
            <tr key={o.id} className="align-top">
              <td className="px-3 py-2 font-mono">
                <Link href={`/orders/${o.id}`} className="text-blue-700 hover:underline dark:text-blue-400">
                  {shortId(o.id)}
                </Link>
              </td>
              <td className="whitespace-nowrap px-3 py-2">{formatDateTime(o.createdAt)}</td>
              {showCustomer && <td className="px-3 py-2">{o.customerEmail}</td>}
              <td className="px-3 py-2">{o.domain}</td>
              <td className="px-3 py-2">{o.provider}</td>
              <td className="px-3 py-2 text-right">{o.mailboxCount}</td>
              <td className="px-3 py-2">
                <StatusBadge status={o.status} />
                {o.attempts > 1 && <span className="ml-1 text-xs text-zinc-500">attempt {o.attempts}</span>}
              </td>
              <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">{o.lastError ?? "—"}</td>
              {showRetry && (
                <td className="px-3 py-2 text-right">{o.status === "FAILED" && <RetryButton orderId={o.id} size="sm" />}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
