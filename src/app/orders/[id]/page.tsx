import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/app/_lib/auth";
import { RefreshButton } from "@/components/RefreshButton";
import { RetryButton } from "@/components/RetryButton";
import { StatusBadge } from "@/components/StatusBadge";
import { isAppError } from "@/domain/errors";
import { formatDateTime, shortId } from "@/lib/format";
import { getOrderDetail } from "@/services/orderService";

export const metadata: Metadata = { title: "Order · Mailbox Order Manager" };

export default async function OrderDetailPage({ params }: PageProps<"/orders/[id]">) {
  const user = await requirePageUser();
  const { id } = await params;
  const order = await getOrderDetail(user, id).catch((err: unknown) => {
    if (isAppError(err) && err.code === "NOT_FOUND") notFound();
    throw err;
  });
  const isAdmin = user.role === "ADMIN";
  const activeCount = order.mailboxes.filter((m) => m.status === "ACTIVE").length;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-8">
      <Link href={isAdmin ? "/admin/orders" : "/orders"} className="text-sm text-blue-700 hover:underline dark:text-blue-400">
        ← {isAdmin ? "All orders" : "My orders"}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">
            {order.domain} <span className="font-mono text-base text-zinc-500">#{shortId(order.id)}</span>
          </h1>
          <div className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
            <StatusBadge status={order.status} />
            <span>
              {order.provider} · {activeCount}/{order.mailboxCount} mailboxes active ·{" "}
              {order.attempts === 0 ? "not started yet" : `attempt ${order.attempts}`}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && order.status === "FAILED" && <RetryButton orderId={order.id} />}
          <RefreshButton />
        </div>
      </div>

      {(order.status === "PENDING" || order.status === "PROVISIONING") && (
        <p className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-300">
          Mailboxes are being set up in the background. Press Refresh to see the latest status.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-zinc-500">Customer</dt>
          <dd>{order.customerEmail}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Created</dt>
          <dd>{formatDateTime(order.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Last updated</dt>
          <dd>{formatDateTime(order.updatedAt)}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Last error</dt>
          <dd>{order.lastError ?? "—"}</dd>
        </div>
      </dl>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Mailboxes</h2>
        <div className="overflow-x-auto rounded-md border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-3 py-2">Address</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Provider ref</th>
                <th className="px-3 py-2">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {order.mailboxes.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 font-mono">{m.address}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={m.status} />
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{m.providerRef ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">{m.error ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Audit log</h2>
        <ol className="flex flex-col gap-2 border-l border-zinc-200 pl-4 dark:border-zinc-800">
          {order.auditLog.map((entry) => (
            <li key={entry.id} className="text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-zinc-500">{formatDateTime(entry.createdAt)}</span>
                {entry.fromStatus ? <StatusBadge status={entry.fromStatus} /> : <span className="text-zinc-500">created</span>}
                <span aria-hidden>→</span>
                <StatusBadge status={entry.toStatus} />
                <span className="text-zinc-600 dark:text-zinc-400">
                  by {entry.actorType.toLowerCase()}
                  {entry.actorLabel && <span className="font-mono text-xs"> ({entry.actorLabel})</span>}
                </span>
              </div>
              {entry.reason && <p className="mt-0.5 text-zinc-600 dark:text-zinc-400">{entry.reason}</p>}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
