import type { Metadata } from "next";
import Link from "next/link";
import { requirePageUser } from "@/app/_lib/auth";
import { OrderFilters } from "@/components/OrderFilters";
import { OrderTable } from "@/components/OrderTable";
import { Pagination } from "@/components/Pagination";
import { RefreshButton } from "@/components/RefreshButton";
import { orderListQuerySchema } from "@/schemas/orderList";
import { listOrders } from "@/services/orderService";

export const metadata: Metadata = { title: "My orders · Mailbox Order Manager" };

export default async function MyOrdersPage({ searchParams }: PageProps<"/orders">) {
  const customer = await requirePageUser("CUSTOMER");
  const query = orderListQuerySchema.parse(await searchParams);
  const result = await listOrders(customer, query);
  const filtered = Boolean(query.status || query.provider);

  const hrefForPage = (page: number) => {
    const params = new URLSearchParams();
    if (query.status) params.set("status", query.status);
    if (query.provider) params.set("provider", query.provider);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    return qs ? `/orders?${qs}` : "/orders";
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-6 py-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">My orders</h1>
        <div className="flex items-center gap-2">
          <RefreshButton />
          <Link
            href="/orders/new"
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            New order
          </Link>
        </div>
      </div>
      {result.total === 0 && !filtered ? (
        <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
          <p className="text-zinc-600 dark:text-zinc-400">You have not ordered any mailboxes yet.</p>
          <Link href="/orders/new" className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-400">
            Place your first order
          </Link>
        </div>
      ) : (
        <>
          <OrderFilters action="/orders" status={query.status} provider={query.provider} />
          <OrderTable orders={result.items} />
          <Pagination page={result.page} pageCount={result.pageCount} total={result.total} hrefForPage={hrefForPage} />
        </>
      )}
    </main>
  );
}
